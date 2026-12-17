import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { SocialHub, Sql } from '../src/online/socialHub';
import { Credentials, LeaderboardResponse, MeResponse, normalizeFriendCode, SessionResponse, weekEnds, weekKey } from '../src/online/social';

// Vite can't resolve node:sqlite as an import yet, so load it the Node way.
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
  let seed = 1;
  const poked: string[][] = [];
  const tokens: Record<string, { uid: string; email: string }> = { 'tok-ann': { uid: 'g-ann', email: 'ann@example.com' }, 'tok-bob': { uid: 'g-bob', email: 'bob@example.com' } };
  const hub = new SocialHub({
    sql: nodeSql(),
    now: () => now,
    random: () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    },
    verifyIdToken: async (t) => tokens[t] ?? null,
    poke: (ids) => poked.push(ids),
  });
  const call = <T>(body: object) => hub.handle(body) as Promise<T>;
  const register = async (name: string) => (await call<SessionResponse>({ action: 'register', name }));
  return { hub, call, register, poked, tick: (ms: number) => (now += ms), at: () => now };
}

describe('social hub', () => {
  it('pokes the other side when something changes for them', async () => {
    const { call, register, poked, hub } = makeHub();
    const ann = await register('Ann');
    const bob = await register('Bob');
    expect(await hub.accountFor(ann.creds)).toBe(ann.account.id);
    expect(await hub.accountFor({ id: ann.account.id, key: 'nope' })).toBeNull();
    await call({ action: 'me', auth: bob.creds });
    poked.length = 0;
    await call({ action: 'add-friend', auth: ann.creds, code: bob.account.code });
    expect(poked).toEqual([[bob.account.id]]);
    await call({ action: 'invite', auth: ann.creds, friendIds: [bob.account.id], room: '12345', game: 'Omaha' });
    expect(poked.at(-1)).toEqual([bob.account.id]);
    // Bob sits down at a table: Ann hears at once. Checking in again from the same table doesn't poke.
    poked.length = 0;
    await call({ action: 'me', auth: bob.creds, room: '12345' });
    expect(poked).toEqual([[ann.account.id]]);
    await call({ action: 'me', auth: bob.creds, room: '12345' });
    expect(poked).toEqual([[ann.account.id]]);
  });

  it('weeks run Monday to Sunday (UTC)', () => {
    expect(weekKey(Date.UTC(2026, 11, 17))).toBe('2026-W51');
    expect(weekKey(Date.UTC(2026, 11, 20, 23))).toBe('2026-W51'); // Sunday
    expect(weekKey(Date.UTC(2026, 11, 21))).toBe('2026-W52'); // Monday
    expect(weekKey(Date.UTC(2027, 0, 1))).toBe('2026-W53');
    expect(weekEnds(Date.UTC(2026, 11, 17, 9))).toBe(Date.UTC(2026, 11, 21));
  });

  it('tidies friend codes as typed', () => {
    expect(normalizeFriendCode('48213')).toBe('48213');
    expect(normalizeFriendCode(' 48 213 ')).toBe('48213');
    expect(normalizeFriendCode('01234')).toBeNull();
    expect(normalizeFriendCode('ABC123')).toBeNull();
  });

  it('adds friends both ways from a code, and shows who is online and where', async () => {
    const { call, register, tick } = makeHub();
    const ann = await register('Ann');
    const bob = await register('Bob');
    expect(ann.account.code).toMatch(/^[1-9]\d{4}$/);
    await call({ action: 'add-friend', auth: ann.creds, code: bob.account.code });
    await call({ action: 'me', auth: bob.creds, room: '12345', game: "Hold'em" });
    const me = await call<MeResponse>({ action: 'me', auth: ann.creds });
    expect(me.friends).toHaveLength(1);
    expect(me.friends[0]).toMatchObject({ name: 'Bob', online: true, room: '12345', game: "Hold'em" });
    const bobs = await call<MeResponse>({ action: 'me', auth: bob.creds });
    expect(bobs.friends.map((f) => f.name)).toEqual(['Ann']);
    tick(120_000);
    const later = await call<MeResponse>({ action: 'me', auth: ann.creds });
    expect(later.friends[0]).toMatchObject({ online: false, room: null });
    await expect(call({ action: 'add-friend', auth: ann.creds, code: ann.account.code })).rejects.toThrow(/own code/);
    await expect(call({ action: 'add-friend', auth: ann.creds, code: '99999' })).rejects.toThrow(/Nobody/);
  });

  it('refuses a wrong key', async () => {
    const { call, register } = makeHub();
    const ann = await register('Ann');
    await expect(call({ action: 'me', auth: { id: ann.creds.id, key: 'nope' } })).rejects.toThrow(/signed out/);
  });

  it('sends room invites only to friends, and they expire', async () => {
    const { call, register, tick } = makeHub();
    const ann = await register('Ann');
    const bob = await register('Bob');
    const cat = await register('Cat');
    await call({ action: 'add-friend', auth: ann.creds, code: bob.account.code });
    const res = await call<{ sent: number }>({ action: 'invite', auth: ann.creds, friendIds: [bob.creds.id, cat.creds.id], room: '54321', game: 'Omaha' });
    expect(res.sent).toBe(1);
    const bobs = await call<MeResponse>({ action: 'me', auth: bob.creds });
    expect(bobs.invites).toHaveLength(1);
    expect(bobs.invites[0]).toMatchObject({ room: '54321', game: 'Omaha', from: { name: 'Ann' } });
    expect((await call<MeResponse>({ action: 'me', auth: cat.creds })).invites).toHaveLength(0);
    await call({ action: 'answer-invite', auth: bob.creds, inviteId: bobs.invites[0].id });
    expect((await call<MeResponse>({ action: 'me', auth: bob.creds })).invites).toHaveLength(0);
    await call({ action: 'invite', auth: ann.creds, friendIds: [bob.creds.id], room: '54321' });
    tick(31 * 60_000);
    expect((await call<MeResponse>({ action: 'me', auth: bob.creds })).invites).toHaveLength(0);
  });

  it('ranks you and your friends by this week’s winnings, per game and overall', async () => {
    const { call, register, tick } = makeHub();
    const ann = await register('Ann');
    const bob = await register('Bob');
    const eve = await register('Eve'); // not a friend
    await call({ action: 'add-friend', auth: ann.creds, code: bob.account.code });
    await call({ action: 'report', auth: ann.creds, board: 'holdem', units: 12.5 });
    await call({ action: 'report', auth: ann.creds, board: 'omaha', units: -4 });
    await call({ action: 'report', auth: bob.creds, board: 'holdem', units: 30 });
    await call({ action: 'report', auth: bob.creds, board: 'holdem', units: 99999 }); // capped
    await call({ action: 'report', auth: eve.creds, board: 'holdem', units: 50 });
    await call({ action: 'report', auth: ann.creds, board: 'blackjack', units: 100 });
    const all = await call<LeaderboardResponse>({ action: 'leaderboard', auth: ann.creds, board: 'poker' });
    expect(all.rows.map((r) => [r.name, r.units, r.hands])).toEqual([
      ['Bob', 1030, 2],
      ['Ann', 8.5, 2],
    ]);
    expect(all.rows[1].me).toBe(true);
    expect(all.boards.sort()).toEqual(['blackjack', 'holdem', 'omaha', 'poker']);
    const bj = await call<LeaderboardResponse>({ action: 'leaderboard', auth: ann.creds, board: 'blackjack' });
    expect(bj.rows.map((r) => r.name)).toEqual(['Ann']);
    // A new week starts empty, with last week's winner remembered.
    tick(7 * 86400000);
    const next = await call<LeaderboardResponse>({ action: 'leaderboard', auth: ann.creds, board: 'poker' });
    expect(next.rows).toEqual([{ id: ann.creds.id, name: 'Ann', units: 0, hands: 0, best: 0, me: true }]);
    expect(next.lastWinner).toEqual({ name: 'Bob', units: 1030 });
    const prev = await call<LeaderboardResponse>({ action: 'leaderboard', auth: ann.creds, board: 'poker', last: true });
    expect(prev.rows[0].name).toBe('Bob');
  });

  it('brings an account to another device with a link code, folding the guest in', async () => {
    const { call, register } = makeHub();
    const ann = await register('Ann');
    const bob = await register('Bob');
    await call({ action: 'add-friend', auth: ann.creds, code: bob.account.code });
    const phone = await register('Lucky Fox');
    await call({ action: 'report', auth: phone.creds, board: 'holdem', units: 5 });
    const { code } = await call<{ code: string }>({ action: 'link-code', auth: ann.creds });
    const moved = await call<SessionResponse>({ action: 'redeem-link', auth: phone.creds, code });
    expect(moved.account.id).toBe(ann.creds.id);
    const me = await call<MeResponse>({ action: 'me', auth: moved.creds });
    expect(me.friends.map((f) => f.name)).toEqual(['Bob']);
    const board = await call<LeaderboardResponse>({ action: 'leaderboard', auth: moved.creds, board: 'holdem' });
    expect(board.rows.find((r) => r.me)).toMatchObject({ units: 5, hands: 1 });
    await expect(call({ action: 'redeem-link', code })).rejects.toThrow(/run out/);
    // The original device still works.
    await call({ action: 'me', auth: ann.creds });
  });

  it('signs in with Google/email: links the account, and another device finds it', async () => {
    const { call, register } = makeHub();
    const pc = await register('Ann');
    const bob = await register('Bob');
    await call({ action: 'add-friend', auth: pc.creds, code: bob.account.code });
    const linked = await call<SessionResponse>({ action: 'firebase', auth: pc.creds, idToken: 'tok-ann' });
    expect(linked.account).toMatchObject({ id: pc.creds.id, email: 'ann@example.com' });
    const phone = await register('Phone guest');
    const moved = await call<SessionResponse>({ action: 'firebase', auth: phone.creds, idToken: 'tok-ann' });
    expect(moved.account.id).toBe(pc.creds.id);
    expect((await call<MeResponse>({ action: 'me', auth: moved.creds })).friends.map((f) => f.name)).toEqual(['Bob']);
    await expect(call({ action: 'firebase', auth: pc.creds, idToken: 'bad' })).rejects.toThrow(/didn't go through/);
    await expect(call({ action: 'firebase', auth: pc.creds, idToken: 'tok-bob' })).rejects.toThrow(/another account/);
    // Signing out ends only this device's session.
    await call({ action: 'sign-out', auth: moved.creds });
    await expect(call({ action: 'me', auth: moved.creds })).rejects.toThrow();
    await call({ action: 'me', auth: pc.creds });
  });

  it('limits friend-code guesses', async () => {
    const { call, register, tick } = makeHub();
    const ann = await register('Ann');
    for (let i = 0; i < 30; i++) await call({ action: 'add-friend', auth: ann.creds, code: String(10000 + i) }).catch(() => {});
    await expect(call({ action: 'add-friend', auth: ann.creds, code: '10099' })).rejects.toThrow(/Too many tries/);
    tick(3600_001);
    await expect(call({ action: 'add-friend', auth: ann.creds, code: '10099' })).rejects.toThrow(/Nobody|own code/);
  });

  it('gives old letter codes a five-digit number', async () => {
    const sql = nodeSql();
    const deps = { sql, now: () => 0, random: Math.random, verifyIdToken: async () => null };
    new SocialHub(deps);
    sql.exec("INSERT INTO accounts (id, name, code, created, seen) VALUES ('u1', 'Old', 'K7QM2P', 0, 0)");
    new SocialHub(deps);
    expect(sql.exec<{ code: string }>("SELECT code FROM accounts WHERE id = 'u1'").toArray()[0].code).toMatch(/^[1-9]\d{4}$/);
  });

  it('rejects junk', async () => {
    const { call, register } = makeHub();
    await expect(call({ action: 'nope' })).rejects.toThrow('Bad request');
    await expect(call({ action: 'register', name: '   ' })).rejects.toThrow(/name/);
    const a: Credentials = (await register('A')).creds;
    await expect(call({ action: 'report', auth: a, board: 'poker', units: 1 })).rejects.toThrow(/Bad report/);
    await expect(call({ action: 'invite', auth: a, friendIds: [], room: 'x' })).rejects.toThrow(/room code/);
  });
});
