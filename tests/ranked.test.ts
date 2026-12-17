import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { SocialHub, Sql } from '../src/online/socialHub';
import { Credentials, RankedBoardResponse, RankedMe, SessionResponse } from '../src/online/social';
import { cleanSettings } from '../src/online/room';
import { BotMeta } from '../src/bots';
import {
  createRankedSession,
  createSession,
  DEFAULT_SETTINGS,
  floorAfter,
  HUMAN_SEAT,
  nextHand,
  queueNextGame,
  RANKED_MIN_HANDS,
  rankedGames,
  rankedSettings,
  rebuyFeeBB,
  rebuyHuman,
  sessionNet,
  shownTier,
  skillTier,
  START_SKILL,
  TIERS,
  updateSkill,
} from '../src/session';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite');
function nodeSql(): Sql {
  const db = new DatabaseSync(':memory:');
  return {
    exec<T>(q: string, ...b: (string | number | null)[]) {
      const rows = db.prepare(q).all(...b) as T[];
      return { toArray: () => rows };
    },
  };
}
function makeHub(start = Date.UTC(2026, 11, 17, 12)) {
  let now = start;
  let seed = 7;
  const hub = new SocialHub({
    sql: nodeSql(),
    now: () => now,
    random: () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    },
    verifyIdToken: async () => null,
  });
  const call = <T>(body: object) => hub.handle(body) as Promise<T>;
  const register = async (name: string) => call<SessionResponse>({ action: 'register', name });
  return { call, register, setNow: (ms: number) => (now = ms) };
}

describe('ranked rules', () => {
  it('holds settings to the ranked rules', () => {
    const s = rankedSettings({ variantId: 'badugi', bigBlind: 100, smallBlind: 50, wild: 'deuces', mode: 'tournament', startingStack: 9999 }, 4);
    expect(s.play).toBe('ranked');
    expect(s.variantId).toBe('holdem');
    expect([s.smallBlind, s.bigBlind, s.startingStack, s.mode, s.wild, s.bettingId]).toEqual([5, 10, 1000, 'cash', 'none', 'no-limit']);
    expect(s.lineup).toEqual(['hard', 'hard', 'hard', 'hard', 'hard']);
    expect(rankedSettings({ variantId: 'stud' }).bettingId).toBe('fixed-limit');
    expect(rankedGames()).toContain('omaha');
    expect(rankedGames()).not.toContain('badugi');
  });

  it('seats the tier lineup and keeps it hand after hand', () => {
    const s = createRankedSession({ variantId: 'holdem' }, 2, 640, 42);
    const levels = s.game.seats.slice(1).map((p) => (p.meta as BotMeta).difficulty);
    expect(levels).toEqual(TIERS[2].lineup);
    expect(s.game.seats[HUMAN_SEAT].stack).toBe(640);
    expect(sessionNet(s)).toBe(0);
    const n = nextHand(s);
    expect(n.game.seats.slice(1).map((p) => (p.meta as BotMeta).difficulty)).toEqual(TIERS[2].lineup);
  });

  it('only queues classic games at a ranked table', () => {
    const s = createRankedSession({}, 0, 1000, 1);
    expect(queueNextGame(s, 'badugi')).toBe(s);
    expect(queueNextGame(s, 'omaha').nextGame).toBe('omaha');
    const casual = createSession(DEFAULT_SETTINGS, 1);
    expect(queueNextGame(casual, 'badugi').nextGame).toBe('badugi');
  });

  it('charges a growing rebuy fee after the first rebuy of the week', () => {
    expect([1, 2, 3, 4, 6, 9].map(rebuyFeeBB)).toEqual([0, 10, 20, 30, 50, 50]);
    const s = createRankedSession({}, 0, 0, 3);
    const first = rebuyHuman(s, 0);
    expect(first.game.seats[HUMAN_SEAT].stack).toBe(1000);
    expect(first.buyIns).toBe(1000);
    const third = rebuyHuman(s, 2);
    expect(third.buyIns).toBe(1200);
    expect(sessionNet(third)).toBe(-200);
    // Casual rebuys stay free.
    const c = createSession(DEFAULT_SETTINGS, 1);
    const broke = { ...c, game: { ...c.game, seats: c.game.seats.map((p, i) => (i === 0 ? { ...p, stack: 0 } : p)) } };
    expect(rebuyHuman(broke, 5).buyIns).toBe(2000);
  });

  it('rates results against the opponents: beating stronger tables counts for more', () => {
    const vsMedium = updateSkill(1200, 5, 1200, 1000) - 1200;
    const vsHard = updateSkill(1200, 5, 1400, 1000) - 1200;
    expect(vsHard).toBeGreaterThan(vsMedium);
    // Breaking even against weaker players loses a little.
    expect(updateSkill(1300, 0, 1000, 1000)).toBeLessThan(1300);
    // One huge pot counts no more than 25 big blinds.
    expect(updateSkill(1200, 400, 1200, 1000)).toBe(updateSkill(1200, 25, 1200, 1000));
  });

  it('drops at most one tier a season', () => {
    expect(skillTier(START_SKILL)).toBe(0);
    expect(skillTier(1600)).toBe(4);
    expect(shownTier(1100, floorAfter(4))).toBe(3);
    expect(floorAfter(0)).toBe(0);
  });

  it('online rooms marked ranked get the ranked rules but keep the owner’s seats and bot level', () => {
    const s = cleanSettings({ play: 'ranked', variantId: 'pineapple', opponents: 2, difficulty: 'hard', bigBlind: 50, wild: 'deuces' });
    expect([s.play, s.variantId, s.bigBlind, s.wild, s.opponents, s.difficulty, s.lineup]).toEqual(['ranked', 'holdem', 10, 'none', 2, 'hard', undefined]);
    expect(cleanSettings({ variantId: 'pineapple' }).play).toBe('casual');
  });
});

describe('ranked board', () => {
  it('scores net big blinds with rebuy fees, needs RANKED_MIN_HANDS hands to place, and moves skill', async () => {
    const { call, register } = makeHub();
    const ann = await register('Ann');
    const bob = await register('Bob');
    await call({ action: 'add-friend', auth: ann.creds, code: bob.account.code });
    for (let i = 0; i < RANKED_MIN_HANDS; i++) await call({ action: 'ranked-hand', auth: bob.creds, units: 0.5, opp: 1400, people: i < 20 });
    const r1 = await call<{ fee: number }>({ action: 'ranked-rebuy', auth: ann.creds });
    const r2 = await call<{ fee: number; me: RankedMe }>({ action: 'ranked-rebuy', auth: ann.creds });
    expect([r1.fee, r2.fee]).toEqual([0, 10]);
    expect(r2.me.week.rebuys).toBe(2);
    const a = await call<{ me: RankedMe }>({ action: 'ranked-hand', auth: ann.creds, units: 50, opp: 1200 });
    expect(a.me.week.units).toBe(40);
    expect(a.me.skill).toBeGreaterThan(START_SKILL);

    const board = await call<RankedBoardResponse>({ action: 'ranked-board', auth: ann.creds });
    // Bob placed (enough hands); Ann has more chips but too few hands, so she's listed after him.
    expect(board.rows.map((r) => [r.name, r.qualified])).toEqual([['Bob', true], ['Ann', false]]);
    expect(board.rows[0]).toMatchObject({ units: RANKED_MIN_HANDS * 0.5, hands: RANKED_MIN_HANDS, people: Math.min(20, RANKED_MIN_HANDS) });
    expect(board.rows[1]).toMatchObject({ units: 40, rebuys: 2, me: true });
    expect(board.rows[0].skill).toBeGreaterThan(START_SKILL);
  });

  it('keeps the ranked bankroll on the account, topped up by a rebuy and fresh each week', async () => {
    const { call, register, setNow } = makeHub(Date.UTC(2026, 11, 16, 12));
    const ann = await register('Ann');
    const fresh = await call<RankedBoardResponse>({ action: 'ranked-board', auth: ann.creds });
    expect(fresh.me.week.stack).toBe(1000);
    const s1 = await call<{ me: RankedMe }>({ action: 'ranked-stack', auth: ann.creds, stack: 1735.4 });
    expect(s1.me.week.stack).toBe(1735);
    // Another device (same account) sees it.
    const link = await call<{ code: string }>({ action: 'link-code', auth: ann.creds });
    const phone = await call<{ creds: Credentials }>({ action: 'redeem-link', code: link.code });
    expect((await call<RankedBoardResponse>({ action: 'ranked-board', auth: phone.creds })).me.week.stack).toBe(1735);
    await call({ action: 'ranked-stack', auth: ann.creds, stack: 0 });
    const r = await call<{ me: RankedMe }>({ action: 'ranked-rebuy', auth: ann.creds });
    expect(r.me.week.stack).toBe(1000);
    await call({ action: 'ranked-stack', auth: ann.creds, stack: -50 });
    expect((await call<RankedBoardResponse>({ action: 'ranked-board', auth: ann.creds })).me.week.stack).toBe(0);
    setNow(Date.UTC(2026, 11, 22, 12));
    expect((await call<RankedBoardResponse>({ action: 'ranked-board', auth: ann.creds })).me.week).toMatchObject({ stack: 1000, rebuys: 0 });
  });

  it('starts a new week from zero and a new season with a one-tier floor', async () => {
    const { call, register, setNow } = makeHub(Date.UTC(2026, 11, 30, 12));
    const ann = await register('Ann');
    // Win big against hard tables until Diamond.
    let me: RankedMe | null = null;
    for (let i = 0; i < 400 && (!me || me.tier < 4); i++) me = (await call<{ me: RankedMe }>({ action: 'ranked-hand', auth: ann.creds, units: 25, opp: 1600 })).me;
    expect(me!.tier).toBe(4);
    expect(me!.season).toBe('2026-12');
    // January: a terrible run can't take her below Platinum this season.
    setNow(Date.UTC(2027, 0, 4, 12));
    for (let i = 0; i < 300; i++) me = (await call<{ me: RankedMe }>({ action: 'ranked-hand', auth: ann.creds, units: -25, opp: 1000 })).me;
    expect(me!.season).toBe('2027-01');
    expect(me!.lastTier).toBe(4);
    expect(me!.floor).toBe(3);
    expect(me!.tier).toBe(3);
    expect(me!.skill).toBeLessThan(TIERS[3].min);
    const board = await call<RankedBoardResponse>({ action: 'ranked-board', auth: ann.creds, last: true });
    expect(board.rows[0].hands).toBeGreaterThan(0);
  });
});
