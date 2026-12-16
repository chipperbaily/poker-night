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
  /** Pineapple: before this street's cards are dealt, everyone still in throws away exactly this many cards (no new ones). */
  discard?: number;
  /** Pass the Trash: after this street's cards, everyone passes this many cards to the player on their left, one pass per entry. */
  pass?: number[];
  /** Roll-up games: after any discard and passes, everyone turns this many of their face-down cards face up. */
  reveal?: number;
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
  /** Lowball games: the LOWEST hand wins. `bestHand` still scores higher = better, so showdowns work unchanged. */
  lowball?: boolean;
  /** Lowball: why one hand beats another, in plain words. */
  explain?(win: EvaluatedHand, lose: EvaluatedHand): string;
  /** Stud games: the up card with the lowest value posts the bring-in (default: lowest rank, clubs lowest). */
  bringInValue?(c: Card): number;
  /** Stud games: strength of the cards showing; the highest acts first on later streets (default: pairs, then high cards). */
  showingScore?(up: Card[]): number;
  /** How a hand is made, in one line, when it isn't the usual "best five cards". */
  handRule?: string;
  /** One short line for the Switch games list. */
  blurb?: string;
  /** A "fun variation": a newer home-game twist, listed apart from the classic casino games. */
  fun?: boolean;
  /** The game in the words table talk should use (streets, no flop in stud games, and so on). */
  talk?: string;
  /** Long-term strategy tips for the coach's notebook. */
  strategy?: string[];
  /** The betting it is usually played with. */
  usualBetting?: 'no-limit' | 'pot-limit' | 'fixed-limit';
}

/** Games where cards are dealt to each player over several streets, some face up (Stud, Razz). */
export const isStudGame = (v: PokerVariant) => v.forcedBets === 'bring-in';
/** Games with one or more draws (Five Card Draw, 2-7 Triple Draw, Badugi). */
export const isDrawGame = (v: PokerVariant) => v.streets.some((s) => s.draw);
/** How many draws the game has. */
export const drawCount = (v: PokerVariant) => v.streets.filter((s) => s.draw).length;
/** Games where players pass cards to each other (Pass the Trash). */
export const isPassGame = (v: PokerVariant) => v.streets.some((s) => s.pass?.length);
