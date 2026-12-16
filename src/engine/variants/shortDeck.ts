import { Card, fullDeck } from '../cards';
import { combinations, EvaluatedHand, evaluate5, HandCategory } from '../evaluator';
import { PokerVariant } from './types';

/**
 * Short Deck (6+ Hold'em): the 2s through 5s are removed, leaving 36 cards.
 * With fewer low cards, flushes are rarer than full houses, so a FLUSH BEATS
 * A FULL HOUSE, and (Triton rules) THREE OF A KIND BEATS A STRAIGHT.
 * The ace plays low in A-6-7-8-9, the lowest straight.
 */
const ORDER: Record<HandCategory, number> = {
  [HandCategory.HighCard]: 0,
  [HandCategory.OnePair]: 1,
  [HandCategory.TwoPair]: 2,
  [HandCategory.Straight]: 3,
  [HandCategory.ThreeOfAKind]: 4,
  [HandCategory.FullHouse]: 5,
  [HandCategory.Flush]: 6,
  [HandCategory.FourOfAKind]: 7,
  [HandCategory.StraightFlush]: 8,
  [HandCategory.FiveOfAKind]: 9,
};
const BASE = 15 ** 5;

export function shortDeckOrder(cat: HandCategory): number {
  return ORDER[cat];
}

export function evaluateShort5(cards: Card[]): EvaluatedHand {
  let e = evaluate5(cards);
  const ranks = new Set(cards.map((c) => c.rank));
  const wheel = ranks.size === 5 && [14, 6, 7, 8, 9].every((r) => ranks.has(r as Card['rank']));
  if (wheel && e.category < HandCategory.Straight) {
    const flush = cards.every((c) => c.suit === cards[0].suit);
    const sorted = cards.slice().sort((a, b) => (a.rank === 14 ? 1 : b.rank === 14 ? -1 : b.rank - a.rank));
    const category = flush ? HandCategory.StraightFlush : HandCategory.Straight;
    e = { category, tiebreak: [9], score: 0, cards: sorted, description: `${flush ? 'Straight Flush' : 'Straight'}, Nine high` };
  } else if (wheel && e.category === HandCategory.Flush) {
    const sorted = cards.slice().sort((a, b) => (a.rank === 14 ? 1 : b.rank === 14 ? -1 : b.rank - a.rank));
    e = { category: HandCategory.StraightFlush, tiebreak: [9], score: 0, cards: sorted, description: 'Straight Flush, Nine high' };
  }
  let tb = 0;
  for (let i = 0; i < 5; i++) tb = tb * 15 + (e.tiebreak[i] ?? 0);
  return { ...e, score: ORDER[e.category] * BASE + tb };
}

export function shortDeckBestHand(hole: Card[], board: Card[]): EvaluatedHand {
  const all = [...hole, ...board];
  let best: EvaluatedHand | null = null;
  for (const c of combinations(all, Math.min(5, all.length))) {
    if (c.length < 5) break;
    const e = evaluateShort5(c);
    if (!best || e.score > best.score) best = e;
  }
  if (!best) throw new Error('Need five cards');
  return best;
}

export const shortDeck: PokerVariant = {
  id: 'short-deck',
  name: 'Short Deck',
  summary: "Hold'em with a 36-card deck (6s up). Flush beats full house; trips beat a straight.",
  rules: [
    "Played like Texas Hold'em: two hole cards, a five-card board, and any five of your seven cards.",
    'All 2s, 3s, 4s and 5s are removed, so there are only 36 cards and hands are much stronger on average.',
    'Because flushes are harder to make with fewer cards of each suit, a FLUSH BEATS A FULL HOUSE.',
    'Three of a kind beats a straight (the "Triton" rule used in most Short Deck games).',
    'The ace can be low in the straight A-6-7-8-9.',
  ],
  holeCards: 2,
  maxPlayers: 7,
  streets: [
    { name: 'preflop', boardCards: 0 },
    { name: 'flop', boardCards: 3 },
    { name: 'turn', boardCards: 1 },
    { name: 'river', boardCards: 1 },
  ],
  deck: () => fullDeck().filter((c) => c.rank >= 6),
  bestHand: shortDeckBestHand,
};
