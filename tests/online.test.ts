import { describe, expect, it } from 'vitest';
import { cardToString, getLegalActions } from '../src/engine';
import { DEFAULT_SETTINGS, GameSession } from '../src/session';
import { createRoomData, Room, RoomDeps } from '../src/online/room';
import { parseClientMsg, RoomInfo, ServerMsg } from '../src/online/protocol';
import { rotateGame } from '../src/online/view';
import { Rng } from '../src/engine';

/** A room with a fake clock: timers run in order when `run` is called. */
function harness(seed = 1, opts: { opponents?: number; turnSeconds?: number; mode?: 'cash' | 'tournament'; variantId?: string } = {}) {
  let now = 1_000_000;
  let timers: { at: number; fn: () => void; id: number }[] = [];
  let nextId = 1;
  const inbox = new Map<string, ServerMsg[]>();
  const rng = new Rng(seed);
  const deps: RoomDeps = {
    now: () => now,
    setTimer: (fn, ms) => {
      const id = nextId++;
      timers.push({ at: now + ms, fn, id });
      return id;
    },
    clearTimer: (h) => {
      timers = timers.filter((t) => t.id !== h);
    },
    send: (id, msg) => inbox.set(id, [...(inbox.get(id) ?? []), msg]),
    save: () => {},
    random: () => rng.next(),
  };
  const data = createRoomData('12345', { ...DEFAULT_SETTINGS, opponents: opts.opponents ?? 4, mode: opts.mode ?? 'cash', botDelayMs: 0, variantId: opts.variantId ?? 'holdem', bettingId: opts.variantId === 'stud' || opts.variantId === 'draw' ? 'fixed-limit' : 'no-limit' }, opts.turnSeconds ?? 30, { token: 'host-token-1', name: 'Ann', id: 'host01' }, now);
  const room = new Room(data, deps);
  const last = (id: string) => [...(inbox.get(id) ?? [])].reverse().find((m) => m.t === 'state') as Extract<ServerMsg, { t: 'state' }> | undefined;
  return {
    room,
    inbox,
    last,
    get now() {
      return now;
    },
    /** Run timers (and the async bot turns they start) up to `ms` of fake time. */
    async run(ms: number, each?: () => void) {
      const end = now + ms;
      for (let guard = 0; guard < 100000; guard++) {
        await new Promise((r) => setTimeout(r, 0));
        each?.();
        timers.sort((a, b) => a.at - b.at);
        const t = timers[0];
        if (!t || t.at > end) break;
        timers.shift();
        now = t.at;
        t.fn();
      }
      now = Math.max(now, end);
    },
  };
}

function views(h: ReturnType<typeof harness>, ids: string[]) {
  return ids.map((id) => h.last(id)!);
}

describe('online rooms', () => {
  it('reads only well-formed messages', () => {
    expect(parseClientMsg('{"t":"act","action":{"type":"raise","to":40.4}}')).toEqual({ t: 'act', action: { type: 'raise', to: 40 } });
    expect(parseClientMsg('{"t":"act","action":{"type":"steal"}}')).toBeNull();
    expect(parseClientMsg('not json')).toBeNull();
    expect(parseClientMsg('{"t":"hello","token":"short","name":"x"}')).toBeNull();
    expect(parseClientMsg('{"t":"hello","token":"abcdefgh12","name":"<b>Bob</b>\\u0000"}')).toEqual({ t: 'hello', token: 'abcdefgh12', name: 'bBob/b' });
    expect(parseClientMsg('{"t":"draw","discard":[0,1,1,9]}')).toBeNull();
  });

  it('shows the rating each person brings as their rank badge', async () => {
    const h = harness();
    h.room.connect('host01');
    const bob = (h.room.join('bob-token-1', 'Bob', 1260) as { id: string }).id;
    h.room.connect(bob);
    h.room.handle('host01', { t: 'start' });
    await h.run(2000);
    const [a] = views(h, ['host01']);
    expect(a.room.players.find((p) => p.id === bob)!.rating).toBe(1260);
    const bobSeat = a.view!.game.seats.findIndex((x) => x.name === 'Bob');
    expect((a.view!.game.seats[bobSeat].meta as { rating?: number }).rating).toBe(1260);
    expect(parseClientMsg(JSON.stringify({ t: 'hello', token: 'abcdefgh12', name: 'Zed', rating: 99999 }))).toMatchObject({ rating: 4000 });
  });

  it('turns the table so each player sits in seat 0', () => {
    const h = harness();
    const ann = 'host01';
    h.room.connect(ann);
    const bob = (h.room.join('bob-token-1', 'Bob') as { id: string }).id;
    h.room.connect(bob);
    h.room.handle(ann, { t: 'start' });
    return h.run(2000).then(() => {
      const real = h.room.data.session!.game;
      const [a, b] = views(h, [ann, bob]);
      expect(a.view!.game.seats[0].name).toBe('Ann');
      expect(b.view!.game.seats[0].name).toBe('Bob');
      expect(b.view!.game.seats[0].holeCards.map(cardToString)).toEqual(real.seats[1].holeCards.map(cardToString));
      // Seat numbers inside the hand follow the turn.
      expect(b.view!.game.hand!.dealerSeat).toBe((real.hand!.dealerSeat - 1 + real.seats.length) % real.seats.length);
      expect(rotateGame(real, 0)).toBe(real);
    });
  });

  it.each(['holdem', 'stud', 'draw', 'omaha-hilo'])('never shows anyone else\'s hidden cards, the deck or bots\' tells (%s)', async (variantId) => {
    const h = harness(7, { opponents: 4, turnSeconds: 20, variantId });
    const ids = ['host01'];
    h.room.connect('host01');
    for (const [tok, name] of [['bob-token-1', 'Bob'], ['cat-token-1', 'Cat']]) {
      const id = (h.room.join(tok, name) as { id: string }).id;
      h.room.connect(id);
      ids.push(id);
    }
    h.room.handle('host01', { t: 'start' });
    const rnd = new Rng(99);
    let checked = 0;
    // People play random legal moves the moment it's their turn.
    const play = () => {
      const s = h.room.data.session;
      if (!s) return;
      const l = getLegalActions(s.game);
      if (!l) return;
      const p = h.room.data.players.find((x) => x.seat === l.seat);
      if (!p) return;
      const r = rnd.next();
      const action = r < 0.15 ? { type: 'fold' as const } : r < 0.75 ? (l.canCheck ? { type: 'check' as const } : { type: 'call' as const }) : l.canRaise ? { type: 'raise' as const, to: l.minRaiseTo! } : { type: 'call' as const };
      h.room.handle(p.id, { t: 'act', action: l.canCall || action.type !== 'call' ? action : { type: 'check' } });
      // Rebuy when broke so the game keeps going.
      for (const x of h.room.data.players) if (x.seat !== null && s.game.seats[x.seat].stack === 0) h.room.handle(x.id, { t: 'rebuy' });
    };
    await h.run(10 * 60_000, () => {
      play();
      const s = h.room.data.session;
      if (!s) return;
      for (const id of ids) {
        const msg = h.last(id);
        const v = msg?.view as GameSession | null;
        if (!v?.game.hand) continue;
        checked++;
        expect(v.game.hand.deck).toEqual([]);
        expect(v.handStart).toBeUndefined();
        const shown = new Set(v.game.hand.result?.hands.map((x) => x.seat) ?? []);
        v.game.seats.forEach((seat, i) => {
          if (i === 0 || shown.has(i)) return;
          // Stud shows some cards face up; everything else must be hidden.
          expect(seat.holeCards.length === 0 || seat.faceUp?.every(Boolean)).toBe(true);
        });
        for (const r of v.history) {
          expect(r.start).toBeUndefined();
          for (const d of r.decisions ?? []) expect(d.seat).toBeUndefined();
        }
        for (const t of v.tells ?? []) expect(t.truth).toBeUndefined();
      }
    });
    const s = h.room.data.session!;
    expect(s.game.handsPlayed).toBeGreaterThan(5);
    expect(checked).toBeGreaterThan(50);
    expect(s.game.seats.every((p) => Number.isInteger(p.stack) && p.stack >= 0)).toBe(true);
  });

  it('checks or folds for a player who has gone, and lets them back in to the same seat', async () => {
    const h = harness(3, { opponents: 1, turnSeconds: 0 });
    h.room.connect('host01');
    const bob = (h.room.join('bob-token-1', 'Bob') as { id: string }).id;
    h.room.connect(bob);
    h.room.handle('host01', { t: 'start' });
    await h.run(1500);
    const before = h.room.data.session!.game.handsPlayed;
    h.room.disconnect(bob);
    // With no time limit Ann's turn could wait for ever, so Ann acts at once; Bob's turns time out.
    await h.run(120_000, () => {
      const s = h.room.data.session!;
      const l = getLegalActions(s.game);
      if (l && l.seat === 0) h.room.handle('host01', { t: 'act', action: l.canCheck ? { type: 'check' } : { type: 'call' } });
    });
    expect(h.room.data.session!.game.handsPlayed).toBeGreaterThan(before + 2);
    const again = h.room.join('bob-token-1', 'Bob');
    expect(again).toEqual({ id: bob });
    expect(h.room.data.players.find((p) => p.id === bob)!.seat).toBe(1);
  });

  it('pauses while nobody is connected', async () => {
    const h = harness(4, { opponents: 3 });
    h.room.connect('host01');
    h.room.handle('host01', { t: 'start' });
    await h.run(1500);
    h.room.disconnect('host01');
    const n = h.room.data.session!.game.handsPlayed;
    await h.run(600_000);
    expect(h.room.data.session!.game.handsPlayed).toBe(n);
  });

  it('seats a newcomer at the next hand, hands a leaver\'s seat to a bot, and moves the host', async () => {
    const h = harness(5, { opponents: 5 });
    h.room.connect('host01');
    h.room.handle('host01', { t: 'start' });
    await h.run(1500);
    expect(h.room.data.session!.game.seats.length).toBe(6);
    const dan = (h.room.join('dan-token-1', 'Dan') as { id: string }).id;
    h.room.connect(dan);
    // Ann folds or checks whenever it's her turn.
    const auto = () => {
      const s = h.room.data.session!;
      const l = getLegalActions(s.game);
      const seat = l?.seat;
      const p = h.room.data.players.find((x) => x.seat === seat);
      if (l && p) h.room.handle(p.id, { t: 'act', action: l.canCheck ? { type: 'check' } : { type: 'fold' } });
    };
    await h.run(120_000, auto);
    const danSeat = h.room.data.players.find((p) => p.id === dan)!.seat;
    expect(danSeat).toBe(6);
    expect(h.last(dan)!.view!.game.seats[0].name).toBe('Dan');
    h.room.handle('host01', { t: 'leave' });
    expect(h.room.data.hostId).toBe(dan);
    await h.run(60_000, auto);
    expect(h.room.data.players.map((p) => p.name)).toEqual(['Dan']);
    expect(h.room.data.session!.game.seats[0].isHuman).toBe(false);
    const info = h.last(dan)!.room as RoomInfo;
    expect(info.hostId).toBe(dan);
  });

  it('refuses moves out of turn and from non-hosts', async () => {
    const h = harness(6, { opponents: 2 });
    h.room.connect('host01');
    const bob = (h.room.join('bob-token-1', 'Bob') as { id: string }).id;
    h.room.connect(bob);
    h.room.handle(bob, { t: 'start' });
    expect(h.room.data.session).toBeNull();
    h.room.handle('host01', { t: 'start' });
    await h.run(1500);
    const s = h.room.data.session!;
    const l = getLegalActions(s.game)!;
    const other = h.room.data.players.find((p) => p.seat !== null && p.seat !== l.seat);
    if (other) {
      h.room.handle(other.id, { t: 'act', action: { type: 'fold' } });
      expect(h.room.data.session).toBe(s);
    }
    h.room.handle(bob, { t: 'kick', playerId: 'host01' });
    expect(h.room.data.players).toHaveLength(2);
  });

  it('lets the only person pause, and resumes when someone joins', async () => {
    const h = harness(7, { opponents: 3, turnSeconds: 20 });
    h.room.connect('host01');
    h.room.handle('host01', { t: 'start' });
    await h.run(1500);
    expect(h.last('host01')!.room.canPause).toBe(true);
    h.room.handle('host01', { t: 'pause', on: true });
    expect(h.last('host01')!.room.paused).toBe(true);
    const before = JSON.stringify(h.room.data.session!.game);
    await h.run(600_000);
    expect(JSON.stringify(h.room.data.session!.game)).toBe(before);
    h.room.handle('host01', { t: 'pause', on: false });
    await h.run(60_000);
    expect(JSON.stringify(h.room.data.session!.game)).not.toBe(before);
    // Two people: no pausing, and a pause ends when someone joins.
    h.room.handle('host01', { t: 'pause', on: true });
    const bob = (h.room.join('bob-token-1', 'Bob') as { id: string }).id;
    h.room.connect(bob);
    expect(h.last(bob)!.room.paused).toBe(false);
    expect(h.last(bob)!.room.canPause).toBe(false);
    h.room.handle(bob, { t: 'pause', on: true });
    expect(h.last(bob)!.room.paused).toBe(false);
    expect(parseClientMsg(JSON.stringify({ t: 'pause', on: 'yes' }))).toBeNull();
  });

  it('renames a player, keeping names unique', async () => {
    const h = harness(8, { opponents: 2 });
    h.room.connect('host01');
    const bob = (h.room.join('bob-token-1', 'Bob') as { id: string }).id;
    h.room.connect(bob);
    h.room.handle('host01', { t: 'start' });
    await h.run(1500);
    h.room.handle(bob, { t: 'rename', name: 'Ann' });
    const me = h.room.data.players.find((p) => p.id === bob)!;
    expect(me.name).not.toBe('Ann');
    h.room.handle(bob, { t: 'rename', name: 'Bobby' });
    expect(me.name).toBe('Bobby');
    expect(h.room.data.session!.game.seats[me.seat!].name).toBe('Bobby');
  });

  it('hands the room to someone still here when the owner is away or leaves', async () => {
    const h = harness(9, { opponents: 3 });
    h.room.connect('host01');
    const bob = (h.room.join('bob-token-1', 'Bob') as { id: string }).id;
    h.room.connect(bob);
    h.room.handle('host01', { t: 'start' });
    await h.run(1500);
    const ownerSeat = () => h.last(bob)!.view!.game.seats.findIndex((x) => x.meta?.owner);
    expect(h.room.data.hostId).toBe('host01');
    expect(ownerSeat()).toBeGreaterThan(0);
    h.room.disconnect('host01');
    await h.run(10_000);
    h.room.handle(bob, { t: 'ping' });
    expect(h.room.data.hostId).toBe('host01');
    await h.run(25_000);
    h.room.handle(bob, { t: 'ping' });
    expect(h.room.data.hostId).toBe(bob);
    expect(ownerSeat()).toBe(0);
    // Ann comes back: Bob keeps it. Bob leaves: Ann is the last one, so she owns it.
    h.room.connect('host01');
    expect(h.room.data.hostId).toBe(bob);
    h.room.handle(bob, { t: 'leave' });
    expect(h.room.data.hostId).toBe('host01');
  });

  it('plays a sit-and-go to the end, tallies the standings, and starts a rematch', async () => {
    const h = harness(10, { opponents: 1, mode: 'tournament', turnSeconds: 0 });
    h.room.connect('host01');
    const bob = (h.room.join('bob-token-1', 'Bob') as { id: string }).id;
    h.room.connect(bob);
    h.room.handle('host01', { t: 'start' });
    // Both shove every hand, so the game ends quickly.
    const auto = () => {
      const s = h.room.data.session;
      const l = s && getLegalActions(s.game);
      const p = l && h.room.data.players.find((x) => x.seat === l.seat);
      if (l && p) h.room.handle(p.id, { t: 'act', action: l.canRaise && l.maxRaiseTo !== null ? { type: 'raise', to: l.maxRaiseTo } : { type: 'call' } });
    };
    for (let k = 0; k < 200 && !h.last(bob)!.room.gameOver; k++) await h.run(5_000, auto);
    const info = h.last(bob)!.room;
    expect(info.gameOver).toBe(true);
    expect(info.gamesPlayed).toBe(1);
    expect(info.standings.map((x) => x.name).sort()).toEqual(['Ann', 'Bob']);
    expect(info.standings.reduce((a, x) => a + x.wins, 0)).toBe(1);
    expect(info.standings.reduce((a, x) => a + x.net, 0)).toBe(0);
    // Emotes show over the sender's seat (from each viewer's own point of view).
    h.room.handle(bob, { t: 'emote', emote: 'GG' });
    expect(h.last(bob)!.room.emotes).toEqual([{ seat: 0, emote: 'GG', msAgo: 0 }]);
    expect(h.last('host01')!.room.emotes[0].seat).toBe(1);
    expect(parseClientMsg(JSON.stringify({ t: 'emote', emote: 'anything' }))).toBeNull();
    // Only the owner can call a rematch.
    h.room.handle(bob, { t: 'rematch' });
    expect(h.last(bob)!.room.gamesPlayed).toBe(1);
    expect(h.last(bob)!.room.gameOver).toBe(true);
    h.room.handle('host01', { t: 'rematch' });
    const again = h.last(bob)!;
    expect(again.room.gameOver).toBe(false);
    expect(again.view!.game.seats.every((x) => x.stack === h.room.data.settings.startingStack)).toBe(true);
    expect(again.room.gamesPlayed).toBe(1);
    h.room.handle('host01', { t: 'rematch', lobby: true });
    expect(h.last(bob)!.room.started).toBe(false);
  });
});
