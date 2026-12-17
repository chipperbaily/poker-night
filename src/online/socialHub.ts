/**
 * The social hub: accounts, friends, room invites and weekly leaderboards,
 * kept in one SQLite database. The worker runs it inside a single Durable
 * Object (worker/src/index.ts); tests run it on Node's built-in SQLite.
 *
 * Nothing here sees cards or game state: the game reports one number per
 * finished hand (big blinds won or lost, or dollars in blackjack).
 */
import {
  ALL_POKER,
  BLACKJACK,
  BoardRow,
  Credentials,
  FRIEND_ALPHABET,
  FRIEND_CODE_RE,
  FriendInfo,
  INVITE_MS,
  INVITE_PUSH_MS,
  InviteInfo,
  isBoard,
  LeaderboardResponse,
  LINK_CODE_MS,
  LINK_CODE_RE,
  MAX_FRIENDS,
  MAX_PUSH_DEVICES,
  MAX_REPORT_UNITS,
  MAX_SOCIAL_NAME,
  MeResponse,
  MyAccount,
  normalizeFriendCode,
  ONLINE_MS,
  previousWeekKey,
  PushPayload,
  SessionResponse,
  SIT_PUSH_MS,
  SOCIAL_ACTIONS,
  weekEnds,
  weekKey,
} from './social';
import { CODE_RE } from './protocol';
import { floorAfter, RANKED_MIN_HANDS, RANKED_STACK, rebuyFeeBB, seasonEnds, seasonKey, shownTier, START_SKILL, updateSkill } from '../session/ranked';
import type { RankedBoardResponse, RankedMe, RankedRow } from './social';
import { buildPushRequest, fromB64url, generateVapidKeys, isPushEndpoint, PushSubscriptionInfo, VapidKeys } from './webPush';

type Value = string | number | null;
export interface Sql {
  exec<T = Record<string, Value>>(query: string, ...bindings: Value[]): { toArray(): T[] };
}

export interface HubDeps {
  sql: Sql;
  now: () => number;
  random: () => number;
  /** Checks a Firebase sign-in token; null if it isn't valid (or sign-in isn't set up). */
  verifyIdToken: (token: string) => Promise<{ uid: string; email: string | null } | null>;
  /**
   * Tell these accounts' open games that something changed for them (a new friend, an
   * invite, a friend sitting down at a table), so they check in now instead of at the
   * next 30-second check-in. Optional: without it, the check-ins still catch everything.
   */
  poke?: (accountIds: string[]) => void;
  /**
   * Phone notifications: send a web push (the worker passes its fetch). Without it,
   * nobody gets pings with the game closed.
   */
  fetch?: (url: string, init: { method: 'POST'; headers: Record<string, string>; body: Uint8Array }) => Promise<{ status: number }>;
  /** Has this account got the game open and in front of them right now? Then the in-game toast is enough. */
  isLive?: (accountId: string) => boolean;
  /** Keep the server awake until a background job (sending pushes) is done. */
  defer?: (job: Promise<unknown>) => void;
  /** Who's sending the pushes (the push services want a contact URL). */
  pushSubject?: string;
}

export class SocialError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

interface AccountRow {
  id: string;
  name: string;
  code: string;
  rating: number | null;
  seen: number;
  room: string | null;
  game: string | null;
  fb_uid: string | null;
  email: string | null;
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, name TEXT NOT NULL, code TEXT NOT NULL UNIQUE, rating REAL, created INTEGER NOT NULL, seen INTEGER NOT NULL, room TEXT, game TEXT, fb_uid TEXT UNIQUE, email TEXT)`,
  `CREATE TABLE IF NOT EXISTS sessions (key_hash TEXT PRIMARY KEY, account TEXT NOT NULL, created INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS sessions_account ON sessions(account)`,
  `CREATE TABLE IF NOT EXISTS friends (a TEXT NOT NULL, b TEXT NOT NULL, since INTEGER NOT NULL, PRIMARY KEY (a, b))`,
  `CREATE INDEX IF NOT EXISTS friends_b ON friends(b)`,
  `CREATE TABLE IF NOT EXISTS invites (id TEXT PRIMARY KEY, from_id TEXT NOT NULL, to_id TEXT NOT NULL, room TEXT NOT NULL, game TEXT, at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS invites_to ON invites(to_id)`,
  `CREATE TABLE IF NOT EXISTS scores (account TEXT NOT NULL, week TEXT NOT NULL, board TEXT NOT NULL, units REAL NOT NULL, hands INTEGER NOT NULL, best REAL NOT NULL, PRIMARY KEY (account, week, board))`,
  `CREATE TABLE IF NOT EXISTS links (code TEXT PRIMARY KEY, account TEXT NOT NULL, expires INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS add_tries (account TEXT NOT NULL, at INTEGER NOT NULL)`,
  // Ranked: the lasting skill rating and season tier, and each week's result.
  `CREATE TABLE IF NOT EXISTS ranked (account TEXT PRIMARY KEY, skill REAL NOT NULL, hands INTEGER NOT NULL, season TEXT NOT NULL, tier INTEGER NOT NULL, peak INTEGER NOT NULL, floor INTEGER NOT NULL, last_tier INTEGER)`,
  // Phone notifications: the server's key pair, each device's subscription, and when each ping last went.
  `CREATE TABLE IF NOT EXISTS push_keys (id INTEGER PRIMARY KEY, public TEXT NOT NULL, private_jwk TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS push_subs (endpoint TEXT PRIMARY KEY, account TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, invites INTEGER NOT NULL, sits INTEGER NOT NULL, created INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS push_subs_account ON push_subs(account)`,
  `CREATE TABLE IF NOT EXISTS push_sent (from_id TEXT NOT NULL, to_id TEXT NOT NULL, kind TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (from_id, to_id, kind))`,
  `CREATE TABLE IF NOT EXISTS ranked_week (account TEXT NOT NULL, week TEXT NOT NULL, units REAL NOT NULL, hands INTEGER NOT NULL, people INTEGER NOT NULL, rebuys INTEGER NOT NULL, fees REAL NOT NULL, best REAL NOT NULL, PRIMARY KEY (account, week))`,
];

interface RankedRowDb {
  account: string;
  skill: number;
  hands: number;
  season: string;
  tier: number;
  peak: number;
  floor: number;
  last_tier: number | null;
}
interface RankedWeekDb {
  account: string;
  week: string;
  units: number;
  hands: number;
  people: number;
  rebuys: number;
  fees: number;
  best: number;
  /** The week's bankroll; null until it first changes ($1,000). */
  stack: number | null;
}
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Most hands one account can add to one board in a week (keeps a stuck client from flooding it). */
const MAX_WEEKLY_HANDS = 20000;
const MAX_PENDING_INVITES = 30;
/** A ranked bankroll can't be reported above this (a whole table's chips many times over). */
const MAX_RANKED_STACK = 1_000_000;
/** Codes are short, so tries are limited: nobody can work through them all to add strangers. */
const MAX_ADD_TRIES_PER_HOUR = 30;

export async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const cleanName = (raw: unknown): string => {
  const n = typeof raw === 'string' ? raw.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, MAX_SOCIAL_NAME) : '';
  if (!n) throw new SocialError('Pick a name first.');
  return n;
};
const validKey = (raw: unknown, bytes: number): raw is string => {
  if (typeof raw !== 'string' || raw.length > 200 || !/^[A-Za-z0-9_-]+=*$/.test(raw)) return false;
  try {
    return fromB64url(raw.replace(/=+$/, '')).length === bytes;
  } catch {
    return false;
  }
};
const cleanGame = (raw: unknown): string | null => (typeof raw === 'string' && raw.trim() ? raw.trim().slice(0, 40) : null);

export class SocialHub {
  constructor(private d: HubDeps) {
    for (const q of SCHEMA) d.sql.exec(q);
    // The ranked bankroll moved from each device to the account (added after ranked_week).
    if (!this.rows<{ name: string }>('PRAGMA table_info(ranked_week)').some((c) => c.name === 'stack')) d.sql.exec('ALTER TABLE ranked_week ADD COLUMN stack REAL');
    // Friend codes used to be six letters and digits: give any old ones a five-digit number.
    for (const a of this.rows<{ id: string; code: string }>('SELECT id, code FROM accounts')) {
      if (!FRIEND_CODE_RE.test(a.code)) d.sql.exec('UPDATE accounts SET code = ? WHERE id = ?', this.freeFriendCode(), a.id);
    }
  }

  private freeFriendCode(): string {
    for (let tries = 0; tries < 200; tries++) {
      const code = String(10000 + Math.floor(this.d.random() * 90000));
      if (!this.one('SELECT 1 AS x FROM accounts WHERE code = ?', code)) return code;
    }
    throw new SocialError('No free friend codes right now. Try again.', 503);
  }

  private rows<T>(q: string, ...b: Value[]): T[] {
    return this.d.sql.exec<T>(q, ...b).toArray();
  }
  private one<T>(q: string, ...b: Value[]): T | null {
    return this.rows<T>(q, ...b)[0] ?? null;
  }

  private randomString(alphabet: string, n: number): string {
    let s = '';
    for (let i = 0; i < n; i++) s += alphabet[Math.floor(this.d.random() * alphabet.length)];
    return s;
  }

  private mine(a: AccountRow): MyAccount {
    return { id: a.id, name: a.name, code: a.code, email: a.email };
  }

  private async newSession(account: string): Promise<Credentials> {
    const key = this.randomString('0123456789abcdef', 40);
    this.d.sql.exec('INSERT INTO sessions (key_hash, account, created) VALUES (?, ?, ?)', await sha256(key), account, this.d.now());
    return { id: account, key };
  }

  private async auth(c: unknown): Promise<AccountRow> {
    const cred = c as Credentials | undefined;
    if (!cred || typeof cred.id !== 'string' || typeof cred.key !== 'string' || cred.key.length > 100) throw new SocialError('Not signed in.', 401);
    const hash = await sha256(cred.key);
    const a = this.one<AccountRow>('SELECT accounts.* FROM sessions JOIN accounts ON accounts.id = sessions.account WHERE sessions.key_hash = ? AND accounts.id = ?', hash, cred.id);
    if (!a) throw new SocialError('This device was signed out. Reload to start again.', 401);
    return a;
  }

  private account(id: string): AccountRow | null {
    return this.one<AccountRow>('SELECT * FROM accounts WHERE id = ?', id);
  }

  /** Which account these credentials belong to (for the live connection), or null. */
  async accountFor(c: unknown): Promise<string | null> {
    try {
      return (await this.auth(c)).id;
    } catch {
      return null;
    }
  }

  private poke(ids: string[]) {
    if (ids.length) this.d.poke?.(ids);
  }

  private friendIds(id: string): string[] {
    return this.rows<{ b: string }>('SELECT b FROM friends WHERE a = ?', id).map((r) => r.b);
  }

  private isFriend(a: string, b: string): boolean {
    return !!this.one('SELECT 1 AS x FROM friends WHERE a = ? AND b = ?', a, b);
  }

  /** Handle one request. Throws SocialError for anything the player should be told. */
  async handle(body: unknown): Promise<unknown> {
    const req = body as Record<string, unknown> | null;
    const action = req?.action;
    if (!req || typeof action !== 'string' || !(SOCIAL_ACTIONS as readonly string[]).includes(action)) throw new SocialError('Bad request');
    const now = this.d.now();
    switch (action) {
      case 'register': {
        const name = cleanName(req.name);
        const id = 'u' + this.randomString('abcdefghijkmnpqrstuvwxyz23456789', 11);
        const code = this.freeFriendCode();
        this.d.sql.exec('INSERT INTO accounts (id, name, code, created, seen) VALUES (?, ?, ?, ?, ?)', id, name, code, now, now);
        const creds = await this.newSession(id);
        return { creds, account: this.mine(this.account(id)!) } satisfies SessionResponse;
      }
      case 'me':
        return this.me(await this.auth(req.auth), req, now);
      case 'rename': {
        const a = await this.auth(req.auth);
        this.d.sql.exec('UPDATE accounts SET name = ? WHERE id = ?', cleanName(req.name), a.id);
        this.poke(this.friendIds(a.id));
        return { account: this.mine(this.account(a.id)!) };
      }
      case 'add-friend': {
        const a = await this.auth(req.auth);
        const code = normalizeFriendCode(String(req.code ?? ''));
        if (!code) throw new SocialError('Friend codes are 5 digits, like 12345.');
        this.d.sql.exec('DELETE FROM add_tries WHERE at < ?', now - 3600_000);
        const tries = this.one<{ n: number }>('SELECT COUNT(*) AS n FROM add_tries WHERE account = ?', a.id)!.n;
        if (tries >= MAX_ADD_TRIES_PER_HOUR) throw new SocialError('Too many tries. Wait a while and try again.', 429);
        this.d.sql.exec('INSERT INTO add_tries (account, at) VALUES (?, ?)', a.id, now);
        const them = this.one<AccountRow>('SELECT * FROM accounts WHERE code = ?', code);
        if (!them) throw new SocialError(`Nobody has the code ${code}. Check it with your friend.`, 404);
        if (them.id === a.id) throw new SocialError("That's your own code. Send it to a friend!");
        const count = this.one<{ n: number }>('SELECT COUNT(*) AS n FROM friends WHERE a = ?', a.id)!.n;
        if (count >= MAX_FRIENDS) throw new SocialError(`You can have up to ${MAX_FRIENDS} friends.`);
        // Sharing your code is saying yes: friendship goes both ways at once.
        this.d.sql.exec('INSERT OR IGNORE INTO friends (a, b, since) VALUES (?, ?, ?)', a.id, them.id, now);
        this.d.sql.exec('INSERT OR IGNORE INTO friends (a, b, since) VALUES (?, ?, ?)', them.id, a.id, now);
        this.poke([them.id]);
        return { friend: this.friendInfo(them, now) };
      }
      case 'remove-friend': {
        const a = await this.auth(req.auth);
        const f = String(req.friendId ?? '');
        this.d.sql.exec('DELETE FROM friends WHERE (a = ? AND b = ?) OR (a = ? AND b = ?)', a.id, f, f, a.id);
        this.d.sql.exec('DELETE FROM invites WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)', a.id, f, f, a.id);
        this.poke([f]);
        return { ok: true };
      }
      case 'invite': {
        const a = await this.auth(req.auth);
        const room = String(req.room ?? '');
        if (!CODE_RE.test(room)) throw new SocialError('Bad room code.');
        const ids = Array.isArray(req.friendIds) ? req.friendIds.filter((x): x is string => typeof x === 'string').slice(0, 50) : [];
        let sent = 0;
        const poked: string[] = [];
        for (const to of ids) {
          if (!this.isFriend(a.id, to)) continue;
          // One invite per friend per room: inviting again just freshens it.
          this.d.sql.exec('DELETE FROM invites WHERE from_id = ? AND to_id = ? AND room = ?', a.id, to, room);
          const pending = this.one<{ n: number }>('SELECT COUNT(*) AS n FROM invites WHERE to_id = ?', to)!.n;
          if (pending >= MAX_PENDING_INVITES) continue;
          this.d.sql.exec('INSERT INTO invites (id, from_id, to_id, room, game, at) VALUES (?, ?, ?, ?, ?, ?)', 'i' + this.randomString(FRIEND_ALPHABET, 10), a.id, to, room, cleanGame(req.game), now);
          sent++;
          poked.push(to);
        }
        this.poke(poked);
        const game = cleanGame(req.game);
        this.push(a.id, poked, 'invites', INVITE_PUSH_MS, now, {
          title: `${a.name} invites you to ${game ?? 'a table'}`,
          body: `Room ${room} · tap to join`,
          tag: `invite-${room}`,
          room,
        });
        return { sent };
      }
      case 'answer-invite': {
        const a = await this.auth(req.auth);
        this.d.sql.exec('DELETE FROM invites WHERE id = ? AND to_id = ?', String(req.inviteId ?? ''), a.id);
        return { ok: true };
      }
      case 'report': {
        const a = await this.auth(req.auth);
        const board = req.board;
        const units = Number(req.units);
        if (!isBoard(board) || board === ALL_POKER || !Number.isFinite(units)) throw new SocialError('Bad report.');
        const u = Math.max(-MAX_REPORT_UNITS, Math.min(MAX_REPORT_UNITS, Math.round(units * 100) / 100));
        const week = weekKey(now);
        const boards = board === BLACKJACK ? [board] : [board, ALL_POKER];
        for (const b of boards) {
          const cur = this.one<{ hands: number }>('SELECT hands FROM scores WHERE account = ? AND week = ? AND board = ?', a.id, week, b);
          if (cur && cur.hands >= MAX_WEEKLY_HANDS) continue;
          this.d.sql.exec(
            `INSERT INTO scores (account, week, board, units, hands, best) VALUES (?, ?, ?, ?, 1, ?)
             ON CONFLICT (account, week, board) DO UPDATE SET units = units + excluded.units, hands = hands + 1, best = MAX(best, excluded.best)`,
            a.id,
            week,
            b,
            u,
            Math.max(0, u),
          );
        }
        return { ok: true };
      }
      case 'leaderboard':
        return this.leaderboard(await this.auth(req.auth), req, now);
      case 'link-code': {
        const a = await this.auth(req.auth);
        this.d.sql.exec('DELETE FROM links WHERE account = ? OR expires < ?', a.id, now);
        let code = '';
        for (let tries = 0; tries < 20; tries++) {
          code = String(100000 + Math.floor(this.d.random() * 900000));
          if (!this.one('SELECT 1 AS x FROM links WHERE code = ?', code)) break;
        }
        this.d.sql.exec('INSERT INTO links (code, account, expires) VALUES (?, ?, ?)', code, a.id, now + LINK_CODE_MS);
        return { code, expires: now + LINK_CODE_MS };
      }
      case 'redeem-link': {
        const code = String(req.code ?? '').replace(/\D/g, '');
        if (!LINK_CODE_RE.test(code)) throw new SocialError('Link codes are 6 digits.');
        const link = this.one<{ account: string; expires: number }>('SELECT account, expires FROM links WHERE code = ?', code);
        if (!link || link.expires < now) throw new SocialError('That code has run out or was already used. Make a new one on your other device.', 404);
        this.d.sql.exec('DELETE FROM links WHERE code = ?', code);
        const current = req.auth ? await this.auth(req.auth).catch(() => null) : null;
        return this.switchTo(current ? { row: current, key: (req.auth as Credentials).key } : null, link.account);
      }
      case 'firebase': {
        const a = await this.auth(req.auth);
        const who = typeof req.idToken === 'string' && req.idToken.length < 5000 ? await this.d.verifyIdToken(req.idToken) : null;
        if (!who) throw new SocialError("Sign-in didn't go through. Try again.", 401);
        const owner = this.one<AccountRow>('SELECT * FROM accounts WHERE fb_uid = ?', who.uid);
        if (owner) {
          if (owner.id !== a.id) return this.switchTo({ row: a, key: (req.auth as Credentials).key }, owner.id);
          this.d.sql.exec('UPDATE accounts SET email = ? WHERE id = ?', who.email, a.id);
          return { creds: req.auth as Credentials, account: this.mine(this.account(a.id)!) } satisfies SessionResponse;
        }
        if (a.fb_uid) throw new SocialError('This device is signed in to another account. Sign out first.', 409);
        this.d.sql.exec('UPDATE accounts SET fb_uid = ?, email = ? WHERE id = ?', who.uid, who.email, a.id);
        return { creds: req.auth as Credentials, account: this.mine(this.account(a.id)!) } satisfies SessionResponse;
      }
      case 'ranked-hand': {
        const a = await this.auth(req.auth);
        const units = Number(req.units);
        const opp = Number(req.opp);
        if (!Number.isFinite(units) || !Number.isFinite(opp)) throw new SocialError('Bad report.');
        const u = Math.max(-MAX_REPORT_UNITS, Math.min(MAX_REPORT_UNITS, Math.round(units * 100) / 100));
        const week = weekKey(now);
        const w = this.rankedWeek(a.id, week);
        if (w.hands >= MAX_WEEKLY_HANDS) return { me: this.rankedMe(a.id, now) };
        const r = this.rankedRow(a.id, now);
        const skill = updateSkill(r.skill, u, Math.max(800, Math.min(2000, opp)), r.hands);
        const tier = shownTier(skill, r.floor);
        this.d.sql.exec('UPDATE ranked SET skill = ?, hands = hands + 1, tier = ?, peak = MAX(peak, ?) WHERE account = ?', skill, tier, tier, a.id);
        this.d.sql.exec(
          'UPDATE ranked_week SET units = units + ?, hands = hands + 1, people = people + ?, best = MAX(best, ?) WHERE account = ? AND week = ?',
          u,
          req.people === true ? 1 : 0,
          Math.max(0, u),
          a.id,
          week,
        );
        return { me: this.rankedMe(a.id, now) };
      }
      case 'ranked-rebuy': {
        const a = await this.auth(req.auth);
        const week = weekKey(now);
        const w = this.rankedWeek(a.id, week);
        const fee = rebuyFeeBB(w.rebuys + 1);
        // A rebuy tops you back up to a full buy-in.
        this.d.sql.exec('UPDATE ranked_week SET rebuys = rebuys + 1, fees = fees + ?, units = units - ?, stack = MAX(COALESCE(stack, ?), ?) WHERE account = ? AND week = ?', fee, fee, RANKED_STACK, RANKED_STACK, a.id, week);
        return { fee, me: this.rankedMe(a.id, now) };
      }
      case 'ranked-stack': {
        // Your chips behind at a solo ranked table, sent as they change (chips already in a pot
        // aren't counted, so walking away from a hand you're losing doesn't get them back).
        const a = await this.auth(req.auth);
        const stack = Number(req.stack);
        if (!Number.isFinite(stack)) throw new SocialError('Bad report.');
        const week = weekKey(now);
        this.rankedWeek(a.id, week);
        this.d.sql.exec('UPDATE ranked_week SET stack = ? WHERE account = ? AND week = ?', Math.max(0, Math.min(MAX_RANKED_STACK, Math.round(stack))), a.id, week);
        return { me: this.rankedMe(a.id, now) };
      }
      case 'ranked-board':
        return this.rankedBoard(await this.auth(req.auth), req, now);
      case 'push-key':
        return { publicKey: (await this.vapidKeys()).publicKey, available: !!this.d.fetch };
      case 'push-subscribe': {
        const a = await this.auth(req.auth);
        const sub = req.sub as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | undefined;
        const p256dh = sub?.keys?.p256dh;
        const secret = sub?.keys?.auth;
        if (!sub || !isPushEndpoint(sub.endpoint) || !validKey(p256dh, 65) || !validKey(secret, 16)) throw new SocialError("This browser's notification details didn't look right.");
        const prefs = (req.prefs ?? {}) as Record<string, unknown>;
        this.d.sql.exec(
          `INSERT INTO push_subs (endpoint, account, p256dh, auth, invites, sits, created) VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (endpoint) DO UPDATE SET account = excluded.account, p256dh = excluded.p256dh, auth = excluded.auth, invites = excluded.invites, sits = excluded.sits`,
          sub.endpoint, a.id, p256dh, secret, prefs.invites === false ? 0 : 1, prefs.sits === false ? 0 : 1, now,
        );
        // Only the newest few devices per account.
        const extra = this.rows<{ endpoint: string }>('SELECT endpoint FROM push_subs WHERE account = ? ORDER BY created DESC LIMIT -1 OFFSET ?', a.id, MAX_PUSH_DEVICES);
        for (const e of extra) this.d.sql.exec('DELETE FROM push_subs WHERE endpoint = ?', e.endpoint);
        return { ok: true };
      }
      case 'push-unsubscribe': {
        const a = await this.auth(req.auth);
        this.d.sql.exec('DELETE FROM push_subs WHERE endpoint = ? AND account = ?', String(req.endpoint ?? ''), a.id);
        return { ok: true };
      }
      case 'sign-out': {
        const a = await this.auth(req.auth);
        this.d.sql.exec('DELETE FROM sessions WHERE key_hash = ?', await sha256((req.auth as Credentials).key));
        return { ok: true, id: a.id };
      }
    }
    throw new SocialError('Bad request');
  }

  /**
   * Move this device onto another account. A guest account left behind is
   * folded into it (its friends and this week's results come along); one
   * that is signed in stays as it is, for its own devices.
   */
  private async switchTo(current: { row: AccountRow; key: string } | null, targetId: string): Promise<SessionResponse> {
    const target = this.account(targetId);
    if (!target) throw new SocialError('That account no longer exists.', 404);
    if (current && current.row.id === target.id) return { creds: { id: target.id, key: current.key }, account: this.mine(target) };
    if (current && !current.row.fb_uid) {
      // The guest's sessions (this device and any it linked) move over with it.
      this.merge(current.row.id, target.id);
      return { creds: { id: target.id, key: current.key }, account: this.mine(this.account(target.id)!) };
    }
    if (current) this.d.sql.exec('DELETE FROM sessions WHERE key_hash = ?', await sha256(current.key));
    const creds = await this.newSession(target.id);
    return { creds, account: this.mine(target) };
  }

  private merge(from: string, into: string) {
    const now = this.d.now();
    for (const f of this.rows<{ b: string }>('SELECT b FROM friends WHERE a = ?', from)) {
      if (f.b === into) continue;
      this.d.sql.exec('INSERT OR IGNORE INTO friends (a, b, since) VALUES (?, ?, ?)', into, f.b, now);
      this.d.sql.exec('INSERT OR IGNORE INTO friends (a, b, since) VALUES (?, ?, ?)', f.b, into, now);
    }
    for (const s of this.rows<{ week: string; board: string; units: number; hands: number; best: number }>('SELECT * FROM scores WHERE account = ?', from)) {
      this.d.sql.exec(
        `INSERT INTO scores (account, week, board, units, hands, best) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (account, week, board) DO UPDATE SET units = units + excluded.units, hands = hands + excluded.hands, best = MAX(best, excluded.best)`,
        into,
        s.week,
        s.board,
        s.units,
        s.hands,
        s.best,
      );
    }
    for (const w of this.rows<RankedWeekDb>('SELECT * FROM ranked_week WHERE account = ?', from)) {
      this.d.sql.exec(
        // The bankroll: the account you sign in to keeps its own, if it has played that week.
        `INSERT INTO ranked_week (account, week, units, hands, people, rebuys, fees, best, stack) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (account, week) DO UPDATE SET units = units + excluded.units, hands = hands + excluded.hands, people = people + excluded.people,
           rebuys = rebuys + excluded.rebuys, fees = fees + excluded.fees, best = MAX(best, excluded.best), stack = COALESCE(stack, excluded.stack)`,
        into, w.week, w.units, w.hands, w.people, w.rebuys, w.fees, w.best, w.stack,
      );
    }
    // The account you sign in to keeps its own rating; a guest's moves over only if it has none.
    this.d.sql.exec('UPDATE OR IGNORE ranked SET account = ? WHERE account = ?', into, from);
    this.d.sql.exec('DELETE FROM ranked WHERE account = ?', from);
    this.d.sql.exec('DELETE FROM ranked_week WHERE account = ?', from);
    this.d.sql.exec('UPDATE invites SET to_id = ? WHERE to_id = ?', into, from);
    this.d.sql.exec('DELETE FROM invites WHERE from_id = ?', from);
    this.d.sql.exec('UPDATE sessions SET account = ? WHERE account = ?', into, from);
    this.d.sql.exec('UPDATE push_subs SET account = ? WHERE account = ?', into, from);
    for (const q of ['DELETE FROM friends WHERE a = ? OR b = ?', 'DELETE FROM scores WHERE account = ? OR account = ?', 'DELETE FROM links WHERE account = ? OR account = ?', 'DELETE FROM accounts WHERE id = ? OR id = ?'])
      this.d.sql.exec(q, from, from);
  }

  // ---- Phone notifications

  /** The server's push key pair, made the first time it's needed and kept with the accounts. */
  private async vapidKeys(): Promise<VapidKeys> {
    const row = this.one<{ public: string; private_jwk: string }>('SELECT public, private_jwk FROM push_keys WHERE id = 1');
    if (row) return { publicKey: row.public, privateJwk: row.private_jwk };
    const keys = await generateVapidKeys();
    this.d.sql.exec('INSERT OR IGNORE INTO push_keys (id, public, private_jwk) VALUES (1, ?, ?)', keys.publicKey, keys.privateJwk);
    const kept = this.one<{ public: string; private_jwk: string }>('SELECT public, private_jwk FROM push_keys WHERE id = 1')!;
    return { publicKey: kept.public, privateJwk: kept.private_jwk };
  }

  /**
   * Ping these accounts' phones, skipping anyone with the game open in front of them
   * (they get the in-game toast), anyone who turned this kind off, and anyone `from`
   * already pinged this way within `everyMs`. Runs in the background.
   */
  private push(from: string, to: string[], kind: 'invites' | 'sits', everyMs: number, now: number, note: PushPayload) {
    const send = this.d.fetch;
    if (!send || !to.length) return;
    const subs: PushSubscriptionInfo[] = [];
    for (const id of to) {
      if (this.d.isLive?.(id)) continue;
      const last = this.one<{ at: number }>('SELECT at FROM push_sent WHERE from_id = ? AND to_id = ? AND kind = ?', from, id, kind);
      if (last && now - last.at < everyMs) continue;
      const mine = this.rows<{ endpoint: string; p256dh: string; auth: string }>(`SELECT endpoint, p256dh, auth FROM push_subs WHERE account = ? AND ${kind} = 1`, id);
      if (!mine.length) continue;
      this.d.sql.exec('INSERT INTO push_sent (from_id, to_id, kind, at) VALUES (?, ?, ?, ?) ON CONFLICT (from_id, to_id, kind) DO UPDATE SET at = excluded.at', from, id, kind, now);
      subs.push(...mine);
    }
    if (!subs.length) return;
    const ttl = kind === 'invites' ? Math.round(INVITE_MS / 1000) : 15 * 60;
    const job = (async () => {
      const keys = await this.vapidKeys();
      await Promise.all(
        subs.map(async (sub) => {
          try {
            const r = await buildPushRequest(sub, JSON.stringify(note), keys, { subject: this.d.pushSubject ?? 'https://chipperbaily.github.io/poker-night/', ttl, now });
            const res = await send(r.url, r.init);
            if (res.status >= 400) console.warn('push refused', res.status);
            // Gone: the device turned notifications off or the app was removed.
            if (res.status === 404 || res.status === 410) this.d.sql.exec('DELETE FROM push_subs WHERE endpoint = ?', sub.endpoint);
          } catch (e) {
            // A push that can't go now is just skipped; the in-game invite is still waiting.
            console.warn('push failed', e instanceof Error ? e.message : e);
          }
        }),
      );
    })();
    if (this.d.defer) this.d.defer(job);
    else void job;
  }

  private friendInfo(f: AccountRow, now: number): FriendInfo {
    const online = now - f.seen < ONLINE_MS;
    return { id: f.id, name: f.name, code: f.code, rating: f.rating === null ? null : Math.round(f.rating), online, room: online ? f.room : null, game: online && f.room ? f.game : null };
  }

  private me(a: AccountRow, req: Record<string, unknown>, now: number): MeResponse {
    const rating = typeof req.rating === 'number' && Number.isFinite(req.rating) ? Math.max(0, Math.min(10000, req.rating)) : a.rating;
    const room = typeof req.room === 'string' && CODE_RE.test(req.room) ? req.room : null;
    this.d.sql.exec('UPDATE accounts SET seen = ?, rating = ?, room = ?, game = ? WHERE id = ?', now, rating, room, room ? cleanGame(req.game) : null, a.id);
    // Sitting down at a table (or leaving one), or coming back online: friends see it now.
    if (room !== a.room || now - a.seen > ONLINE_MS) this.poke(this.friendIds(a.id));
    // Sat down at a new table: friends with the game closed get a ping (not the ones already at that table).
    if (room && room !== a.room) {
      const game = cleanGame(req.game);
      const away = this.rows<{ b: string; room: string | null; seen: number }>('SELECT friends.b, accounts.room, accounts.seen FROM friends JOIN accounts ON accounts.id = friends.b WHERE friends.a = ?', a.id)
        .filter((f) => !(f.room === room && now - f.seen < ONLINE_MS))
        .map((f) => f.b);
      this.push(a.id, away, 'sits', SIT_PUSH_MS, now, {
        title: `${a.name} sat down at ${game ?? 'a table'}`,
        body: `Room ${room} · tap to join them`,
        tag: `sit-${a.id}`,
        room,
      });
    }
    // Tidy old invites and link codes now and then.
    this.d.sql.exec('DELETE FROM invites WHERE at < ?', now - INVITE_MS);
    this.d.sql.exec('DELETE FROM push_sent WHERE at < ?', now - SIT_PUSH_MS);
    const friends = this.rows<AccountRow>('SELECT accounts.* FROM friends JOIN accounts ON accounts.id = friends.b WHERE friends.a = ?', a.id)
      .map((f) => this.friendInfo(f, now))
      .sort((x, y) => Number(y.online) - Number(x.online) || x.name.localeCompare(y.name));
    const invites = this.rows<{ id: string; from_id: string; name: string; room: string; game: string | null; at: number }>(
      'SELECT invites.id, invites.from_id, accounts.name, invites.room, invites.game, invites.at FROM invites JOIN accounts ON accounts.id = invites.from_id WHERE invites.to_id = ? ORDER BY invites.at DESC',
      a.id,
    ).map((i): InviteInfo => ({ id: i.id, from: { id: i.from_id, name: i.name }, room: i.room, game: i.game, at: i.at }));
    return { account: this.mine(this.account(a.id)!), friends, invites, week: weekKey(now), weekEnds: weekEnds(now) };
  }

  private leaderboard(a: AccountRow, req: Record<string, unknown>, now: number): LeaderboardResponse {
    const board = isBoard(req.board) ? req.board : ALL_POKER;
    const week = req.last ? previousWeekKey(now) : weekKey(now);
    const people = this.rows<{ id: string; name: string }>('SELECT id, name FROM accounts WHERE id = ? OR id IN (SELECT b FROM friends WHERE a = ?)', a.id, a.id);
    const names = new Map(people.map((p) => [p.id, p.name]));
    const ids = [...names.keys()];
    const marks = ids.map(() => '?').join(',');
    const scores = this.rows<{ account: string; units: number; hands: number; best: number }>(`SELECT account, units, hands, best FROM scores WHERE week = ? AND board = ? AND account IN (${marks})`, week, board, ...ids);
    const rows: BoardRow[] = scores
      .map((s) => ({ id: s.account, name: names.get(s.account) ?? '?', units: Math.round(s.units * 10) / 10, hands: s.hands, best: Math.round(s.best * 10) / 10, me: s.account === a.id }))
      .sort((x, y) => y.units - x.units || y.hands - x.hands);
    // You always appear, even before playing a hand this week.
    if (!rows.some((r) => r.me)) rows.push({ id: a.id, name: a.name, units: 0, hands: 0, best: 0, me: true });
    const last = this.one<{ account: string; units: number }>(`SELECT account, units FROM scores WHERE week = ? AND board = ? AND account IN (${marks}) ORDER BY units DESC LIMIT 1`, previousWeekKey(now), board, ...ids);
    const boards = this.rows<{ board: string }>(`SELECT DISTINCT board FROM scores WHERE week = ? AND account IN (${marks})`, week, ...ids).map((b) => b.board);
    return {
      board,
      week,
      rows,
      lastWinner: last && last.units > 0 ? { name: names.get(last.account) ?? '?', units: Math.round(last.units * 10) / 10 } : null,
      boards,
      weekEnds: weekEnds(now),
    };
  }

  // ---- Ranked

  /** Your ranked record, rolled into the current season (a new month sets the one-tier floor). */
  private rankedRow(id: string, now: number): RankedRowDb {
    const season = seasonKey(now);
    let r = this.one<RankedRowDb>('SELECT * FROM ranked WHERE account = ?', id);
    if (!r) {
      const tier = shownTier(START_SKILL, 0);
      this.d.sql.exec('INSERT INTO ranked (account, skill, hands, season, tier, peak, floor, last_tier) VALUES (?, ?, 0, ?, ?, ?, 0, NULL)', id, START_SKILL, season, tier, tier);
      return this.one<RankedRowDb>('SELECT * FROM ranked WHERE account = ?', id)!;
    }
    if (r.season !== season) {
      const floor = floorAfter(r.tier);
      const tier = shownTier(r.skill, floor);
      this.d.sql.exec('UPDATE ranked SET season = ?, last_tier = ?, floor = ?, tier = ?, peak = ? WHERE account = ?', season, r.tier, floor, tier, tier, id);
      r = this.one<RankedRowDb>('SELECT * FROM ranked WHERE account = ?', id)!;
    }
    return r;
  }

  private rankedWeek(id: string, week: string): RankedWeekDb {
    this.d.sql.exec('INSERT OR IGNORE INTO ranked_week (account, week, units, hands, people, rebuys, fees, best) VALUES (?, ?, 0, 0, 0, 0, 0, 0)', id, week);
    return this.one<RankedWeekDb>('SELECT * FROM ranked_week WHERE account = ? AND week = ?', id, week)!;
  }

  private rankedMe(id: string, now: number): RankedMe {
    const r = this.rankedRow(id, now);
    const w = this.one<RankedWeekDb>('SELECT * FROM ranked_week WHERE account = ? AND week = ?', id, weekKey(now));
    return {
      skill: Math.round(r.skill),
      tier: r.tier,
      peak: r.peak,
      floor: r.floor,
      lastTier: r.last_tier,
      hands: r.hands,
      season: r.season,
      seasonEnds: seasonEnds(now),
      week: { units: round1(w?.units ?? 0), hands: w?.hands ?? 0, people: w?.people ?? 0, rebuys: w?.rebuys ?? 0, fees: w?.fees ?? 0, stack: w?.stack ?? RANKED_STACK },
    };
  }

  private rankedBoard(a: AccountRow, req: Record<string, unknown>, now: number): RankedBoardResponse {
    const me = this.rankedMe(a.id, now);
    const week = req.last ? previousWeekKey(now) : weekKey(now);
    const people = this.rows<{ id: string; name: string }>('SELECT id, name FROM accounts WHERE id = ? OR id IN (SELECT b FROM friends WHERE a = ?)', a.id, a.id);
    const names = new Map(people.map((p) => [p.id, p.name]));
    const ids = [...names.keys()];
    const marks = ids.map(() => '?').join(',');
    const ranks = new Map(this.rows<RankedRowDb>(`SELECT * FROM ranked WHERE account IN (${marks})`, ...ids).map((r) => [r.account, r]));
    const rowOf = (w: RankedWeekDb): RankedRow => {
      const r = ranks.get(w.account);
      // A friend's tier as it stands this season (they may not have played since the month turned).
      const tier = !r ? 0 : r.season === seasonKey(now) ? r.tier : shownTier(r.skill, floorAfter(r.tier));
      return {
        id: w.account,
        name: names.get(w.account) ?? '?',
        units: round1(w.units),
        hands: w.hands,
        people: w.people,
        rebuys: w.rebuys,
        best: round1(w.best),
        tier,
        skill: Math.round(r?.skill ?? START_SKILL),
        qualified: w.hands >= RANKED_MIN_HANDS,
        me: w.account === a.id,
      };
    };
    const rows = this.rows<RankedWeekDb>(`SELECT * FROM ranked_week WHERE week = ? AND account IN (${marks}) AND (hands > 0 OR rebuys > 0)`, week, ...ids)
      .map(rowOf)
      // Players with enough hands first, then by net.
      .sort((x, y) => Number(y.qualified) - Number(x.qualified) || y.units - x.units || y.hands - x.hands);
    if (!rows.some((r) => r.me)) rows.push(rowOf({ account: a.id, week, units: 0, hands: 0, people: 0, rebuys: 0, fees: 0, best: 0, stack: null }));
    const last = this.one<RankedWeekDb>(
      `SELECT * FROM ranked_week WHERE week = ? AND hands >= ? AND account IN (${marks}) ORDER BY units DESC LIMIT 1`,
      previousWeekKey(now),
      RANKED_MIN_HANDS,
      ...ids,
    );
    return {
      week,
      weekEnds: weekEnds(now),
      minHands: RANKED_MIN_HANDS,
      rows,
      me,
      lastWinner: last && last.units > 0 ? { name: names.get(last.account) ?? '?', units: round1(last.units), rebuys: last.rebuys } : null,
    };
  }
}
