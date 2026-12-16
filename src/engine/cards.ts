import { Rng } from './rng';

export const SUITS = ['c', 'd', 'h', 's'] as const;
export type Suit = (typeof SUITS)[number];
/** 2..14, where 11=J, 12=Q, 13=K, 14=A */
export type Rank = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14;
export const RANKS: Rank[] = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];

export interface Card {
  rank: Rank;
  suit: Suit;
  /** The joker (wild-card games). It carries an ace's rank so code that ignores wilds still works. */
  joker?: true;
}

/** The single joker added to the deck in "joker wild" games. */
export const JOKER: Card = { rank: 14, suit: 's', joker: true };

const RANK_CHARS: Record<number, string> = {
  2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: 'T', 11: 'J', 12: 'Q', 13: 'K', 14: 'A',
};
const RANK_NAMES: Record<number, [string, string]> = {
  2: ['Two', 'Twos'], 3: ['Three', 'Threes'], 4: ['Four', 'Fours'], 5: ['Five', 'Fives'],
  6: ['Six', 'Sixes'], 7: ['Seven', 'Sevens'], 8: ['Eight', 'Eights'], 9: ['Nine', 'Nines'],
  10: ['Ten', 'Tens'], 11: ['Jack', 'Jacks'], 12: ['Queen', 'Queens'], 13: ['King', 'Kings'], 14: ['Ace', 'Aces'],
};
export const SUIT_SYMBOLS: Record<Suit, string> = { c: '♣', d: '♦', h: '♥', s: '♠' };

export function rankName(rank: number, plural = false): string {
  return RANK_NAMES[rank][plural ? 1 : 0];
}
export function rankChar(rank: number): string {
  return RANK_CHARS[rank];
}

/** "As", "Td", "7h" */
export function cardToString(c: Card): string {
  if (c.joker) return 'Joker';
  return RANK_CHARS[c.rank] + c.suit;
}

export function parseCard(s: string): Card {
  const r = s[0].toUpperCase();
  const suit = s[1]?.toLowerCase() as Suit;
  const rank = Number(Object.keys(RANK_CHARS).find((k) => RANK_CHARS[Number(k)] === r)) as Rank;
  if (!rank || !SUITS.includes(suit)) throw new Error(`Bad card: ${s}`);
  return { rank, suit };
}

export function parseCards(s: string): Card[] {
  return s.trim().split(/\s+/).filter(Boolean).map(parseCard);
}

export function sameCard(a: Card, b: Card): boolean {
  return a.rank === b.rank && a.suit === b.suit && !a.joker === !b.joker;
}

export function fullDeck(): Card[] {
  const deck: Card[] = [];
  for (const suit of SUITS) for (const rank of RANKS) deck.push({ rank, suit });
  return deck;
}

/** Fisher-Yates shuffle using the seeded RNG. Returns a new array. */
export function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
