import { Difficulty } from '../bots';
import type { WildId } from '../engine';

export type GameMode = 'cash' | 'tournament';
export type BustPolicy = 'replace' | 'leave';
export type DifficultySetting = Difficulty | 'mixed';
/** How the game changes between hands: never, a new game every orbit, or whoever deals picks. */
export type GameSwitch = 'fixed' | 'rotate' | 'dealer';
/** Casual (every game, coach, free rebuys, no ranked skill) or Ranked (see ranked.ts). */
export type PlayMode = 'casual' | 'ranked';

/** The betting each game is usually played with. */
export const USUAL_BETTING: Record<string, string> = {
  holdem: 'no-limit',
  'short-deck': 'no-limit',
  omaha: 'pot-limit',
  'omaha-hilo': 'pot-limit',
  stud: 'fixed-limit',
  draw: 'fixed-limit',
  pineapple: 'no-limit',
  'crazy-pineapple': 'no-limit',
  'big-o': 'pot-limit',
  razz: 'fixed-limit',
  'deuce-seven': 'fixed-limit',
  badugi: 'fixed-limit',
  'pass-trash': 'fixed-limit',
};

export interface GameSettings {
  playerName: string;
  opponents: number; // 1..6
  difficulty: DifficultySetting;
  mode: GameMode;
  bettingId: string; // 'no-limit' | 'pot-limit' | 'fixed-limit'
  variantId: string; // 'holdem'
  startingStack: number;
  smallBlind: number;
  bigBlind: number;
  /** Cash games: what happens when a bot runs out of chips. Tournaments always 'leave'. */
  bustPolicy: BustPolicy;
  /** Tournaments: blinds go up every N hands. */
  handsPerLevel: number;
  /** Milliseconds a bot "thinks" before acting. */
  botDelayMs: number;
  /** Start the next hand automatically after a few seconds. */
  autoDeal: boolean;
  /** Mixed games. Older saves lack it: 'fixed'. */
  gameSwitch?: GameSwitch;
  /** Games used by 'rotate' and 'dealer' (empty or missing: all of them). */
  mixGames?: string[];
  /** Wild cards, in the games they fit (Short Deck and Hi-Lo always play without). */
  wild?: WildId;
  /** Casual or Ranked. Older saves lack it: casual. */
  play?: PlayMode;
  /** Ranked: the bot levels around the table, seat by seat (overrides `difficulty`). */
  lineup?: Difficulty[];
}

export const DEFAULT_SETTINGS: GameSettings = {
  playerName: 'You',
  opponents: 5,
  difficulty: 'medium',
  mode: 'cash',
  bettingId: 'no-limit',
  variantId: 'holdem',
  startingStack: 1000,
  smallBlind: 5,
  bigBlind: 10,
  bustPolicy: 'replace',
  handsPerLevel: 10,
  botDelayMs: 800,
  autoDeal: false,
  gameSwitch: 'fixed',
};

export const BOT_SPEEDS = [
  { label: 'Slow', ms: 1400 },
  { label: 'Normal', ms: 800 },
  { label: 'Fast', ms: 350 },
  { label: 'Instant', ms: 0 },
];
