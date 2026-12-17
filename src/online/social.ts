/**
 * Friends, room invites and the weekly friends leaderboard: what the game and
 * the room server's social hub (src/online/socialHub.ts, run by the worker)
 * say to each other. Every request is a POST of JSON to /social/<action>.
 *
 * Accounts: each device gets a guest account by itself (an id plus a secret
 * key kept in that browser). Signing in with Google or email (Firebase), or a
 * one-time link code, brings the same account to another device.
 */

/** Friend codes: 6 letters/digits, no look-alikes (0/O, 1/I/L). Shown as ABC-DEF. */
export const FRIEND_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const FRIEND_CODE_RE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/;
/** One-time codes for bringing your account to another device. */
export const LINK_CODE_RE = /^\d{6}$/;
export const MAX_SOCIAL_NAME = 16;
export const MAX_FRIENDS = 200;
/** Seen this recently = online. The game checks in about every 30 seconds while open. */
export const ONLINE_MS = 75_000;
/** Invites to a room are forgotten after this long. */
export const INVITE_MS = 30 * 60_000;
export const LINK_CODE_MS = 10 * 60_000;
/** One hand never counts for more than this on the leaderboard (big blinds, or dollars in blackjack). */
export const MAX_REPORT_UNITS = 1000;

/** Leaderboards: all poker games together, each game, and blackjack. */
export const ALL_POKER = 'poker';
export const BLACKJACK = 'blackjack';
const BOARD_RE = /^[a-z0-9-]{2,24}$/;
export const isBoard = (b: unknown): b is string => typeof b === 'string' && BOARD_RE.test(b);

/** Tidy a friend code as typed ("abc-def", "abc def") into ABCDEF, or null. */
export function normalizeFriendCode(raw: string): string | null {
  const c = raw.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return FRIEND_CODE_RE.test(c) ? c : null;
}
export const showFriendCode = (c: string) => `${c.slice(0, 3)}-${c.slice(3)}`;

/** The week a moment belongs to, e.g. "2026-W51" (ISO weeks: Monday to Sunday, UTC). */
export function weekKey(ms: number): string {
  const d = new Date(ms);
  const day = (d.getUTCDay() + 6) % 7; // Monday = 0
  const thursday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day + 3));
  const yearStart = Date.UTC(thursday.getUTCFullYear(), 0, 1);
  const week = 1 + Math.floor((thursday.getTime() - yearStart) / (7 * 86400000));
  return `${thursday.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

/** When the current week's leaderboard resets (next Monday 00:00 UTC). */
export function weekEnds(ms: number): number {
  const d = new Date(ms);
  const day = (d.getUTCDay() + 6) % 7;
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day + 7);
}

export function previousWeekKey(ms: number): string {
  return weekKey(ms - 7 * 86400000);
}

// ---- Shapes

export interface Credentials {
  id: string;
  key: string;
}

export interface MyAccount {
  id: string;
  name: string;
  /** Friend code, ABCDEF. */
  code: string;
  /** Signed in with Google or email: shown so you know which. */
  email: string | null;
}

export interface FriendInfo {
  id: string;
  name: string;
  code: string;
  rating: number | null;
  online: boolean;
  /** The room they're sitting in, if they're online in one. */
  room: string | null;
  /** Game name shown with it, e.g. "Hold'em". */
  game: string | null;
}

export interface InviteInfo {
  id: string;
  from: { id: string; name: string };
  room: string;
  game: string | null;
  at: number;
}

export interface MeResponse {
  account: MyAccount;
  friends: FriendInfo[];
  invites: InviteInfo[];
  week: string;
  weekEnds: number;
}

export interface BoardRow {
  id: string;
  name: string;
  units: number;
  hands: number;
  /** Best single hand this week. */
  best: number;
  me: boolean;
}

export interface LeaderboardResponse {
  board: string;
  week: string;
  rows: BoardRow[];
  /** Last week's winner among you and your friends. */
  lastWinner: { name: string; units: number } | null;
  /** Boards that you or your friends have played this week. */
  boards: string[];
  weekEnds: number;
}

/** Sent back when signing in or linking a device switches this device to an account. */
export interface SessionResponse {
  creds: Credentials;
  account: MyAccount;
}

export type SocialRequest =
  | { action: 'register'; name: string }
  | { action: 'me'; auth: Credentials; rating?: number; room?: string | null; game?: string | null }
  | { action: 'rename'; auth: Credentials; name: string }
  | { action: 'add-friend'; auth: Credentials; code: string }
  | { action: 'remove-friend'; auth: Credentials; friendId: string }
  | { action: 'invite'; auth: Credentials; friendIds: string[]; room: string; game?: string | null }
  | { action: 'answer-invite'; auth: Credentials; inviteId: string }
  | { action: 'report'; auth: Credentials; board: string; units: number }
  | { action: 'leaderboard'; auth: Credentials; board: string; last?: boolean }
  | { action: 'link-code'; auth: Credentials }
  | { action: 'redeem-link'; auth?: Credentials; code: string }
  | { action: 'firebase'; auth: Credentials; idToken: string }
  | { action: 'sign-out'; auth: Credentials };

export const SOCIAL_ACTIONS = ['register', 'me', 'rename', 'add-friend', 'remove-friend', 'invite', 'answer-invite', 'report', 'leaderboard', 'link-code', 'redeem-link', 'firebase', 'sign-out'] as const;
