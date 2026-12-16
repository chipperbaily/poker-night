import { GameState, LegalActions, PlayerAction } from '../engine';
import { OpponentModel } from './opponentModel';

export type Difficulty = 'easy' | 'medium' | 'hard';

/** Stored in Seat.meta for bot seats. */
export interface BotMeta {
  strategyId: string;
  personalityId: string;
  difficulty: Difficulty;
  /** Which of the regulars this is (see cast.ts). Older saves may lack it. */
  castId?: string;
  [key: string]: unknown;
}

/**
 * Everything a bot may use to decide. `view` comes from getPlayerView, so
 * it contains no hidden information (no deck, no opponents' hole cards).
 */
export interface BotContext {
  view: GameState;
  seat: number;
  legal: LegalActions;
  meta: BotMeta;
  /** Public statistics on opponents, learned from what happened at the table. */
  model: OpponentModel;
  random: () => number;
}

/**
 * A bot strategy. Implement this to add a new kind of bot (e.g. an LLM bot).
 * May be async so remote/LLM strategies fit the same interface.
 */
export interface BotStrategy {
  id: string;
  name: string;
  decide(ctx: BotContext): PlayerAction | Promise<PlayerAction>;
}
