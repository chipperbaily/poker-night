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
  minRaiseTo: number | null;
  maxRaiseTo: number | null;
  currentBet: number;
  potTotal: number;
}

export type GameEvent =
  | { kind: 'hand-start'; handNumber: number; dealerSeat: number }
  | { kind: 'blind'; seat: number; blind: 'small' | 'big' | 'ante'; amount: number; allIn: boolean }
  | { kind: 'action'; seat: number; street: string; action: ActionKind; amount: number; toTotal: number; allIn: boolean }
  | { kind: 'street'; street: string; newCards: Card[]; board: Card[] }
  | { kind: 'uncalled'; seat: number; amount: number }
  | { kind: 'showdown'; reveals: { seat: number; cards: Card[]; description: string }[] }
  | { kind: 'award'; seats: number[]; amount: number; potIndex: number; description: string };

export interface PotResult {
  amount: number;
  eligible: number[];
  winners: number[];
  /** Winning hand description, absent when won uncontested. */
  winningHand?: string;
  /** Plain-English lines explaining how the winner(s) compared to the others. */
  explanation: string[];
}

export interface ShowdownHand {
  seat: number;
  holeCards: Card[];
  hand: EvaluatedHand;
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
  /** 'street-end': the betting round is over and the game waits for `advance()`. */
  phase: 'betting' | 'street-end' | 'complete';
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
