/**
 * Friends, room invites and the weekly friends leaderboard: what the game and
 * the room server's social hub (src/online/socialHub.ts, run by the worker)
 * say to each other. Every request is a POST of JSON to /social/<action>.
 *
 * Accounts: each device gets a guest account by itself (an id plus a secret
 * key kept in that browser). Signing in with Google or email (Firebase), or a
 * one-time link code, brings the same account to another device.
 */
import { weekKey } from '../session/ranked';

/** Letters and digits for ids (no look-alikes such as 0/O and 1/I/L). */
export const FRIEND_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
/** Friend codes are five-digit numbers, 10000-99999. */
export const FRIEND_CODE_RE = /^[1-9]\d{4}$/;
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

/** Tidy a friend code as typed ("12 345") into 12345, or null. */
export function normalizeFriendCode(raw: string): string | null {
  const c = raw.replace(/[\s-]/g, '');
  return FRIEND_CODE_RE.test(c) ? c : null;
}

/** The week a moment belongs to, e.g. "2026-W51" (ISO weeks: Monday to Sunday, UTC). */
export { weekKey };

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
  /** Friend code, five digits. */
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

// ---- Ranked

/** Your ranked standing: the skill rating (never resets), this season's tier and this week's result. */
export interface RankedMe {
  skill: number;
  /** Index into TIERS (src/session/ranked.ts). */
  tier: number;
  /** Highest tier reached this season. */
  peak: number;
  /** This season you can't drop below this tier. */
  floor: number;
  /** The tier you finished last season with, if you played ranked then. */
  lastTier: number | null;
  /** Lifetime ranked hands. */
  hands: number;
  season: string;
  seasonEnds: number;
  /** This week; `stack` is your ranked bankroll (chips you carry from table to table, on any device). */
  week: { units: number; hands: number; people: number; rebuys: number; fees: number; stack: number };
}

export interface RankedRow {
  id: string;
  name: string;
  /** Net this week in big blinds, rebuy fees taken off. */
  units: number;
  hands: number;
  /** Hands played at tables with other people (the rest were against bots). */
  people: number;
  rebuys: number;
  best: number;
  tier: number;
  skill: number;
  /** Played enough hands this week to place. */
  qualified: boolean;
  me: boolean;
}

export interface RankedBoardResponse {
  week: string;
  weekEnds: number;
  minHands: number;
  rows: RankedRow[];
  me: RankedMe;
  /** Last week's ranked winner among you and your friends (only players who qualified). */
  lastWinner: { name: string; units: number; rebuys: number } | null;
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
  | { action: 'sign-out'; auth: Credentials }
  /** A finished ranked hand: net big blinds, and the average skill of the opponents dealt in. */
  | { action: 'ranked-hand'; auth: Credentials; units: number; opp: number; people?: boolean }
  /** A ranked rebuy: counts toward the week, and the 2nd one on costs a fee. */
  | { action: 'ranked-rebuy'; auth: Credentials }
  | { action: 'ranked-stack'; auth: Credentials; stack: number }
  | { action: 'ranked-board'; auth: Credentials; last?: boolean }
  /** The server's public push key, needed to turn notifications on. */
  | { action: 'push-key' }
  /** Turn phone notifications on (or change which ones) for this device's browser. */
  | { action: 'push-subscribe'; auth: Credentials; sub: { endpoint: string; keys: { p256dh: string; auth: string } }; prefs: PushPrefs }
  | { action: 'push-unsubscribe'; auth: Credentials; endpoint: string };

export const SOCIAL_ACTIONS = ['register', 'me', 'rename', 'add-friend', 'remove-friend', 'invite', 'answer-invite', 'report', 'leaderboard', 'link-code', 'redeem-link', 'firebase', 'sign-out', 'ranked-hand', 'ranked-rebuy', 'ranked-stack', 'ranked-board', 'push-key', 'push-subscribe', 'push-unsubscribe'] as const;

// ---- Phone notifications

/** Which pings a device wants. */
export interface PushPrefs {
  /** A friend invites you to their table. */
  invites: boolean;
  /** A friend sits down at an online table. */
  sits: boolean;
}

/** What a notification carries (encrypted on the way; only the subscribed device reads it). */
export interface PushPayload {
  title: string;
  body: string;
  /** Same tag = replaces the earlier notification instead of stacking. */
  tag: string;
  /** Tapping it opens this room. */
  room: string;
}

/** A friend sitting down pings each friend at most this often. */
export const SIT_PUSH_MS = 30 * 60_000;
/** Inviting the same friend again pings them at most this often. */
export const INVITE_PUSH_MS = 2 * 60_000;
/** Most devices one account gets notifications on. */
export const MAX_PUSH_DEVICES = 10;
