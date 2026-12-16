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
 * Omaha (variants/omaha.ts) is an example: 4 hole cards, same streets, and a
 * bestHand that uses exactly 2 hole + 3 board cards.
 */
export interface PokerVariant {
  id: string;
  name: string;
  /** One line for menus. */
  summary: string;
  /** How to play, shown on the rules page. */
  rules: string[];
  holeCards: number;
  /** Omaha-style rule: a hand uses exactly two hole cards and three board cards. */
  usesExactlyTwoHoleCards?: boolean;
  streets: StreetDef[];
  bestHand(hole: Card[], board: Card[]): EvaluatedHand;
  /** The deck used, if not the standard 52 cards (e.g. Short Deck). */
  deck?: () => Card[];
}
