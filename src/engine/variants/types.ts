import { Card } from '../cards';
import { EvaluatedHand } from '../evaluator';
import { LowHand } from '../types';
import type { WildRule } from '../wild';

export interface StreetDef {
  /** e.g. "preflop", "flop", "turn", "river" */
  name: string;
  /** Community cards dealt at the start of this street. */
  boardCards: number;
  /** Stud: cards dealt to each player at the start of this street, face down and face up. */
  downCards?: number;
  upCards?: number;
  /** Draw games: players may swap up to this many cards before this street's betting. */
  draw?: number;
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
  /** Best high hand; `wild` gives the wild cards in play (wild-card games). */
  bestHand(hole: Card[], board: Card[], wild?: WildRule | null): EvaluatedHand;
  /** Can wild cards be played in this game? */
  wildOk?: boolean;
  /** Hi-Lo games: best qualifying low hand, or null. */
  lowHand?(hole: Card[], board: Card[]): LowHand | null;
  /** 'bring-in' (Stud): antes, and the lowest face-up card must open. Default: blinds. */
  forcedBets?: 'blinds' | 'bring-in';
  /** Fixed limit: the street index where the big bet starts (default 2). */
  bigBetFromStreet?: number;
  /** Most players the game supports (deck size). */
  maxPlayers?: number;
  /** The deck used, if not the standard 52 cards (e.g. Short Deck). */
  deck?: () => Card[];
}
