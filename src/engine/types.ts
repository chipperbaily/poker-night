import type { WildId } from './wild';
import { Card } from './cards';
import { EvaluatedHand } from './evaluator';

export type PlayerStatus =
  | 'active' // in the hand and can still act
  | 'folded'
  | 'allin' // in the hand, no chips left to bet
  | 'out'; // not dealt in (no chips)

export interface Seat {
  id: string;
  name: string;
  isHuman: boolean;
  /** Free-form data for layers above the engine (e.g. bot personality). The engine never reads it. */
  meta?: Record<string, unknown>;
  stack: number;
  holeCards: Card[];
  /** Stud: which hole cards everyone can see (same order as holeCards). Missing = all face down. */
  faceUp?: boolean[];
  status: PlayerStatus;
  /** Chips put in on the current street. */
  betThisStreet: number;
  /** Chips put in during the whole hand. */
  totalBet: number;
  /** Has acted since the last full raise on this street. */
  hasActed: boolean;
  lastAction: ActionKind | null;
}

export interface TableConfig {
  variantId: string;
  bettingId: string;
  smallBlind: number;
  bigBlind: number;
  ante: number;
  startingStack: number;
  /** Wild cards for this hand ('none' or missing: no wilds). */
  wild?: WildId;
}

export type ActionKind = 'fold' | 'check' | 'call' | 'bet' | 'raise';

export type PlayerAction =
  | { type: 'fold' }
  | { type: 'check' }
  | { type: 'call' }
  /** Bet or raise so that this player's total bet on the street equals `to`. */
  | { type: 'raise'; to: number };

export interface LegalActions {
  seat: number;
  canFold: boolean;
  canCheck: boolean;
  canCall: boolean;
  /** Chips needed to call (capped at stack). 0 when checking is possible. */
  callAmount: number;
  canRaise: boolean;
  /** True when nobody has bet yet this street, so a raise is labelled "Bet". */
  isOpeningBet: boolean;
  /** Stud: raising now "completes" the bring-in to a full bet. */
  isCompletion?: boolean;
  minRaiseTo: number | null;
  maxRaiseTo: number | null;
  currentBet: number;
  potTotal: number;
}

export type GameEvent =
  | { kind: 'hand-start'; handNumber: number; dealerSeat: number }
  | { kind: 'blind'; seat: number; blind: 'small' | 'big' | 'ante' | 'bring-in'; amount: number; allIn: boolean }
  | { kind: 'deal'; street: string; cards: { seat: number; up: Card[]; down: number }[] }
  /** A player swaps cards (draw games), throws cards away (`mode: 'discard'`, Pineapple) or picks cards to pass (`mode: 'pass'`). */
  | { kind: 'draw'; seat: number; count: number; mode?: 'discard' | 'pass' }
  | { kind: 'action'; seat: number; street: string; action: ActionKind; amount: number; toTotal: number; allIn: boolean }
  | { kind: 'street'; street: string; newCards: Card[]; board: Card[] }
  | { kind: 'uncalled'; seat: number; amount: number }
  | { kind: 'showdown'; reveals: { seat: number; cards: Card[]; description: string }[] }
  | {
      kind: 'award'; seats: number[]; amount: number; potIndex: number; description: string;
      /** Hi-Lo split pots: who won each half, and the low hand. */
      high?: number[]; low?: { seats: number[]; amount: number; description: string };
    };

export interface PotResult {
  amount: number;
  eligible: number[];
  winners: number[];
  /** Winning hand description, absent when won uncontested. */
  winningHand?: string;
  /** Hi-Lo games: who won the low half (empty when no hand qualified for low). */
  lowWinners?: number[];
  lowHand?: string;
  /** Plain-English lines explaining how the winner(s) compared to the others. */
  explanation: string[];
}

export interface ShowdownHand {
  seat: number;
  holeCards: Card[];
  hand: EvaluatedHand;
  /** Hi-Lo games: the best qualifying low, if any. */
  low?: LowHand | null;
}

/** An "eight or better" low hand. Lower `score` is better. */
export interface LowHand {
  score: number;
  cards: Card[];
  /** e.g. "8-6-4-2-A low" */
  description: string;
}

export interface HandResult {
  reason: 'uncontested' | 'showdown';
  pots: PotResult[];
  hands: ShowdownHand[];
  /** Change in stack for each seat over the hand. */
  netChange: number[];
  /** Short human summary lines, e.g. "Alice wins $240 with Flush, Ace high". */
  summary: string[];
}

export interface HandState {
  number: number;
  dealerSeat: number;
  sbSeat: number;
  bbSeat: number;
  streetIndex: number;
  street: string;
  /**
   * 'street-end': the betting round is over and the game waits for `advance()`.
   * 'draw': draw games, players swap cards one at a time (see `applyDraw`).
   */
  phase: 'betting' | 'street-end' | 'draw' | 'complete';
  /** Draw phase: whose turn it is to discard. */
  drawToAct?: number | null;
  /** Draw phase: seats still to draw, in order. */
  drawQueue?: number[];
  /**
   * What the 'draw' phase is for: swapping cards (draw games, the default), throwing
   * cards away with nothing in return (Pineapple), or passing cards left (Pass the Trash).
   */
  drawMode?: 'draw' | 'discard' | 'pass';
  /** Cards each player swaps (at most), throws away or passes (exactly) in this phase. */
  drawCount?: number;
  /** Pass the Trash: passes still to come this street, e.g. [2, 1]. */
  passLeft?: number[];
  /** Pass the Trash: each seat's chosen cards (indexes), kept secret until everyone has picked. */
  passPicks?: (number[] | null)[];
  /** Draw games: discarded cards, reshuffled if the deck runs out. */
  discards?: Card[];
  /** Stud: the bring-in has been posted and nobody has completed yet. */
  bringInPending?: boolean;
  /** Follow the Queen: the rank made wild by the card dealt face up after the latest face-up queen. */
  followRank?: number | null;
  /** Follow the Queen: a queen was the latest face-up card, so the next one sets the wild rank. */
  followPending?: boolean;
  board: Card[];
  deck: Card[];
  currentBet: number;
  lastRaiseSize: number;
  raisesThisStreet: number;
  toAct: number | null;
  startStacks: number[];
  events: GameEvent[];
  result: HandResult | null;
}

export interface GameState {
  schemaVersion: 1;
  config: TableConfig;
  seats: Seat[];
  hand: HandState | null;
  /** Dealer of the most recent hand, -1 before the first. */
  lastDealer: number;
  handsPlayed: number;
  rngState: number;
}

export class EngineError extends Error {}
