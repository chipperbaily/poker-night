import { Card } from '../cards';
import { EvaluatedHand } from '../evaluator';

export interface StreetDef {
  /** e.g. "preflop", "flop", "turn", "river" */
  name: string;
  /** Community cards dealt at the start of this street. */
  boardCards: number;
}

/**
 * A poker variant describes WHAT is dealt and HOW hands are made.
 * Betting flow (blinds, rounds, pots) is shared by every variant.
 * To add Omaha, for example: holeCards 4, same streets, and a bestHand
 * that uses exactly 2 hole + 3 board cards.
 */
export interface PokerVariant {
  id: string;
  name: string;
  holeCards: number;
  streets: StreetDef[];
  bestHand(hole: Card[], board: Card[]): EvaluatedHand;
}
