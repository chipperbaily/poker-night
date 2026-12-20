import { describe, expect, it } from 'vitest';
import { act, advanceHand, createSession, DEFAULT_SETTINGS, emptyProfile, GameSession, HUMAN_SEAT, nextHand, rebuyHuman, recordHand, replaySteps, rivalryLabel } from '../src/session';
import { BotMeta, getBotAction, getCharacter } from '../src/bots';
import { LocalSaveStore } from '../src/storage/saves';
import { getLegalActions, Rng } from '../src/engine';

// Seeded so bot decisions (and so these tests) are the same every run.
const rng = new Rng(99);

class MemStorage {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}

/** Play a hand where the human always calls/checks (or folds if asked). */
async function playHand(s: GameSession, humanFolds = false): Promise<GameSession> {
  s = nextHand(s);
  while (s.game.hand!.phase !== 'complete') {
    if (s.game.hand!.phase === 'street-end') {
      s = advanceHand(s);
      continue;
    }
    const l = getLegalActions(s.game)!;
    if (l.seat === HUMAN_SEAT) {
      s = act(s, l.seat, humanFolds ? { type: 'fold' } : l.canCheck ? { type: 'check' } : { type: 'call' });
    } else s = act(s, l.seat, await getBotAction(s.game, s.model, () => rng.next()));
  }
  return s;
}

describe('session', () => {
  it('creates a table with the right players', () => {
    const s = createSession({ ...DEFAULT_SETTINGS, opponents: 3 }, 1);
    expect(s.game.seats).toHaveLength(4);
    expect(s.game.seats[0].isHuman).toBe(true);
    expect(new Set(s.game.seats.map((p) => p.name)).size).toBe(4);
  });

  it('records history and learns', async () => {
    let s = createSession({ ...DEFAULT_SETTINGS, opponents: 2 }, 2);
    let played = 0;
    for (; played < 5 && s.status === 'playing'; played++) s = await playHand(s);
    // The always-calling human can go broke early; every hand played must be recorded.
    expect(s.history).toHaveLength(played);
    expect(played).toBeGreaterThanOrEqual(1);
    expect(Object.keys(s.model.players)).toContain('human');
  });

  it('tournament blinds go up', async () => {
    let s = createSession({ ...DEFAULT_SETTINGS, opponents: 2, mode: 'tournament', handsPerLevel: 2 }, 3);
    for (let i = 0; i < 3 && s.status === 'playing'; i++) s = await playHand(s, true);
    expect(s.game.config.bigBlind).toBe(20);
  });

  it('replaces busted bots in replace mode, seats them out in leave mode', () => {
    for (const policy of ['replace', 'leave'] as const) {
      let s = createSession({ ...DEFAULT_SETTINGS, opponents: 3, bustPolicy: policy }, 4);
      s.game.seats[2].stack = 0; // simulate a bust
      const oldName = s.game.seats[2].name;
      s = nextHand(s);
      if (policy === 'replace') {
        expect(s.game.seats[2].name).not.toBe(oldName);
        expect(s.game.seats[2].status).toBe('active');
      } else {
        expect(s.game.seats[2].meta?.left).toBe(true);
        expect(s.game.seats[2].status).toBe('out');
      }
    }
  });

  it('human bust and rebuy', () => {
    let s = createSession({ ...DEFAULT_SETTINGS, opponents: 1 }, 5);
    s = { ...s, status: 'busted', game: { ...s.game, seats: s.game.seats.map((p, i) => (i === 0 ? { ...p, stack: 0 } : p)) } };
    s = rebuyHuman(s);
    expect(s.status).toBe('playing');
    expect(s.game.seats[0].stack).toBe(1000);
  });

  it('saves and loads mid-hand', async () => {
    const store = new LocalSaveStore(new MemStorage() as unknown as Storage);
    let s = createSession(DEFAULT_SETTINGS, 6);
    s = await playHand(s);
    s = nextHand(s);
    store.save('2', s);
    const loaded = store.load('2')!;
    expect(loaded).toEqual(JSON.parse(JSON.stringify(s)));
    expect(store.list()[0]).toMatchObject({ slot: '2', handsPlayed: 1 });
    store.clear('2');
    expect(store.load('2')).toBeNull();
  });

  it('ignores a corrupt save', () => {
    const mem = new MemStorage();
    mem.setItem('holdem.save.1', '{not json');
    const store = new LocalSaveStore(mem as unknown as Storage);
    expect(store.load('1')).toBeNull();
    expect(store.list()).toEqual([]);
  });
  it('keeps a coach review of each human decision', async () => {
    let s = createSession({ ...DEFAULT_SETTINGS, opponents: 2 }, 5);
    for (let n = 0; n < 4 && s.status === 'playing'; n++) s = await playHand(s);
    const reviewed = s.history.flatMap((h) => h.decisions ?? []);
    expect(reviewed.length).toBeGreaterThan(0);
    for (const h of s.history) {
      for (const d of h.decisions ?? []) {
        const e = h.events[d.eventIndex];
        expect(e.kind === 'action' && e.seat === HUMAN_SEAT).toBe(true);
        expect(['good', 'ok', 'mistake']).toContain(d.verdict);
        expect(d.tip.length).toBeGreaterThan(5);
      }
    }
    expect(s.pendingDecisions ?? []).toHaveLength(0);
  });
  it('seats the regulars and tracks rivalries with them', async () => {
    let s = createSession({ ...DEFAULT_SETTINGS, opponents: 3 }, 8);
    const bots = s.game.seats.slice(1).map((p) => p.meta as BotMeta);
    for (const m of bots) expect(getCharacter(m.castId)?.personalityId).toBe(m.personalityId);
    let profile = emptyProfile();
    for (let n = 0; n < 3 && s.status === 'playing'; n++) {
      s = await playHand(s);
      profile = recordHand(profile, s).profile;
    }
    const ids = Object.keys(profile.rivals);
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) expect(profile.rivals[id].hands).toBeGreaterThan(0);
  });

  it('keeps the casual rating forgiving', async () => {
    let s = createSession({ ...DEFAULT_SETTINGS, opponents: 3 }, 11);
    let profile = emptyProfile();
    for (let n = 0; n < 40 && s.status === 'playing'; n++) {
      s = await playHand(s);
      const r = recordHand(profile, s);
      const net = s.game.hand!.result!.netChange[HUMAN_SEAT];
      // A busted hand never costs more than 8 points; wins always count more than same-sized losses.
      expect(r.delta).toBeGreaterThanOrEqual(-8);
      if (net < 0 && s.game.seats[HUMAN_SEAT].stack > 0) expect(r.delta).toBeGreaterThan(-3.01);
      profile = r.profile;
    }
  });

  it('labels a rivalry only after enough hands', () => {
    expect(rivalryLabel({ hands: 5, showdowns: 3, beatThem: 0, net: -100 })).toBeNull();
    expect(rivalryLabel({ hands: 40, showdowns: 8, beatThem: 1, net: -900 })!.label).toBe('Nemesis');
    expect(rivalryLabel({ hands: 40, showdowns: 8, beatThem: 4, net: 10 })!.label).toBe('Rival');
  });
  it('rebuilds each hand step by step for the table replay', async () => {
    let s = createSession({ ...DEFAULT_SETTINGS, opponents: 4 }, 12);
    for (let n = 0; n < 6 && s.status === 'playing'; n++) s = await playHand(s);
    expect(s.history.length).toBeGreaterThan(0);
    for (const h of s.history) {
      const steps = replaySteps(h)!;
      expect(steps).not.toBeNull();
      const last = steps[steps.length - 1].state;
      expect(last.hand!.events).toEqual(h.events);
      expect(last.hand!.phase).toBe('complete');
    }
  });
});
