/**
 * Messages between the game and the room server (one WebSocket per player).
 * Seat numbers in messages the server sends are always from the receiver's
 * point of view: they sit in seat 0.
 */
import type { PlayerAction } from '../engine';
import type { GameSession, GameSettings } from '../session';

/** Room codes are five digits, 10000-99999. */
export const CODE_RE = /^[1-9]\d{4}$/;
export const MAX_NAME = 16;
export const MAX_CHAT = 200;
/** Most seats at a table. */
export const MAX_SEATS = 7;
/** Seconds a player has to act (0 = no limit while connected). */
export const TURN_CHOICES = [20, 30, 60, 0] as const;
export const DEFAULT_TURN_SECONDS = 30;

/** Settings the host may change once the game is running. */
export const LIVE_SETTINGS = ['botDelayMs', 'gameSwitch', 'mixGames', 'wild'] as const;

export interface CreateRoomRequest {
  settings: GameSettings;
  turnSeconds: number;
  /** The host's secret, so they can reconnect as host. */
  token: string;
}

export interface RoomSummary {
  code: string;
  started: boolean;
  players: number;
  game: string;
  full: boolean;
}

export type ClientMsg =
  | { t: 'hello'; token: string; name: string; /** Your solo rating, shown as a rank badge (optional). */ rating?: number }
  | { t: 'act'; action: PlayerAction }
  | { t: 'draw'; discard: number[] }
  | { t: 'chat'; text: string }
  | { t: 'rebuy' }
  /** Ready for the next hand (everyone ready deals at once). */
  | { t: 'deal' }
  | { t: 'leave' }
  /** Change the name others see. */
  | { t: 'rename'; name: string }
  /** Pause or resume the table; only allowed while you're the only person in the room. */
  | { t: 'pause'; on: boolean }
  /** A quick reaction shown over your seat for a few seconds. */
  | { t: 'emote'; emote: string }
  /** Owner, between hands: start a fresh game now, or go back to the lobby to change it. */
  | { t: 'rematch'; lobby?: boolean }
  | { t: 'ping' }
  // Host only:
  | { t: 'start' }
  | { t: 'settings'; patch: Partial<GameSettings>; turnSeconds?: number }
  | { t: 'pick-game'; variantId: string | null }
  | { t: 'kick'; playerId: string };

export interface RoomPlayerInfo {
  id: string;
  name: string;
  connected: boolean;
  isHost: boolean;
  /** Seat from your point of view (you are 0), or null while waiting for a seat. */
  seat: number | null;
  /** Their solo rating, if their copy of the game sent it. */
  rating?: number;
}

/** Quick reactions people can send at the table. */
export const EMOTES = ['👍', '😂', '😮', '😬', '🔥', '👏', '🤔', '😴', 'GG', 'Nice hand!', 'Unlucky!', 'Hurry up!'] as const;

/** How the people in a room have done, game by game, since the room opened. */
export interface Standing {
  name: string;
  games: number;
  wins: number;
  /** Chips won or lost over all games, counting rebuys. */
  net: number;
}

export interface RoomInfo {
  code: string;
  /** Your player id. */
  you: string;
  hostId: string;
  started: boolean;
  players: RoomPlayerInfo[];
  settings: GameSettings;
  turnSeconds: number;
  /** Whose turn it is (your point of view) and how long they have left. */
  turn: { seat: number; msLeft: number | null } | null;
  /** Players who pressed "Next hand". */
  ready: string[];
  /** Milliseconds until the next hand is dealt, while waiting between hands. */
  nextHandIn: number | null;
  /** The table is paused (only possible while one person is in the room). */
  paused: boolean;
  /** You may pause: you're the only person here. */
  canPause: boolean;
  /** The game has ended (one player left, or every person is out): time for a rematch. */
  gameOver: boolean;
  /** Games finished in this room, and how everyone did. */
  gamesPlayed: number;
  standings: Standing[];
  /** Recent emotes, by seat (your point of view). */
  emotes: { seat: number; emote: string; msAgo: number }[];
}

export type ServerMsg =
  /**
   * The table as you see it. To keep messages small, `sameHistory` means the finished-hands list
   * hasn't changed since the last message on this connection: keep the one you have.
   */
  | { t: 'state'; room: RoomInfo; view: GameSession | null; sameHistory?: boolean }
  | { t: 'error'; message: string; fatal?: boolean }
  | { t: 'pong' };

/** Checks a message from a player; anything malformed becomes null. */
export function parseClientMsg(raw: unknown): ClientMsg | null {
  let m: unknown;
  try {
    m = typeof raw === 'string' ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
  if (!m || typeof m !== 'object') return null;
  const o = m as Record<string, unknown>;
  switch (o.t) {
    case 'hello':
      return typeof o.token === 'string' && o.token.length >= 8 && o.token.length <= 64 && typeof o.name === 'string'
        ? { t: 'hello', token: o.token, name: cleanName(o.name), ...(typeof o.rating === 'number' && Number.isFinite(o.rating) ? { rating: Math.round(Math.max(0, Math.min(4000, o.rating))) } : {}) }
        : null;
    case 'act': {
      const a = o.action as Record<string, unknown> | undefined;
      if (!a || typeof a !== 'object') return null;
      if (a.type === 'fold' || a.type === 'check' || a.type === 'call') return { t: 'act', action: { type: a.type } };
      if (a.type === 'raise' && typeof a.to === 'number' && Number.isFinite(a.to)) return { t: 'act', action: { type: 'raise', to: Math.round(a.to) } };
      return null;
    }
    case 'draw':
      return Array.isArray(o.discard) && o.discard.length <= 5 && o.discard.every((i) => Number.isInteger(i) && i >= 0 && i < 7)
        ? { t: 'draw', discard: [...new Set(o.discard as number[])] }
        : null;
    case 'chat':
      return typeof o.text === 'string' && o.text.trim() ? { t: 'chat', text: o.text.trim().slice(0, MAX_CHAT) } : null;
    case 'rename':
      return typeof o.name === 'string' && o.name.trim() ? { t: 'rename', name: cleanName(o.name) } : null;
    case 'emote':
      return typeof o.emote === 'string' && (EMOTES as readonly string[]).includes(o.emote) ? { t: 'emote', emote: o.emote } : null;
    case 'rematch':
      return { t: 'rematch', ...(o.lobby === true ? { lobby: true } : {}) };
    case 'pause':
      return typeof o.on === 'boolean' ? { t: 'pause', on: o.on } : null;
    case 'pick-game':
      return o.variantId === null || typeof o.variantId === 'string' ? { t: 'pick-game', variantId: o.variantId as string | null } : null;
    case 'kick':
      return typeof o.playerId === 'string' ? { t: 'kick', playerId: o.playerId } : null;
    case 'settings':
      return o.patch && typeof o.patch === 'object'
        ? { t: 'settings', patch: o.patch as Partial<GameSettings>, ...(typeof o.turnSeconds === 'number' ? { turnSeconds: o.turnSeconds } : {}) }
        : null;
    case 'rebuy':
    case 'deal':
    case 'leave':
    case 'ping':
    case 'start':
      return { t: o.t };
    default:
      return null;
  }
}

export function cleanName(name: string): string {
  // eslint-disable-next-line no-control-regex
  return name.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, MAX_NAME) || 'Player';
}
