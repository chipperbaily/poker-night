import { Card } from './cards';
import { combinations } from './evaluator';
import { LowHand } from './types';

/**
 * "Eight or better" low: five DIFFERENT ranks, all 8 or lower, aces low.
 * Straights and flushes don't count against a low. The best low is the one
 * whose highest card is lowest (8-6-4-2-A beats 8-7-3-2-A). Lower score = better.
 */
export function evaluateLow5(cards: Card[]): LowHand | null {
  const vals = cards.map((c) => (c.rank === 14 ? 1 : c.rank));
  if (vals.some((v) => v > 8) || new Set(vals).size !== 5) return null;
  const desc = vals.slice().sort((a, b) => b - a);
  let score = 0;
  for (const v of desc) score = score * 15 + v;
  const label = desc.map((v) => (v === 1 ? 'A' : String(v))).join('-');
  const ordered = cards.slice().sort((a, b) => (b.rank === 14 ? 1 : b.rank) - (a.rank === 14 ? 1 : a.rank));
  return { score, cards: ordered, description: `${label} low` };
}

/** Best low from any five of the cards. */
export function bestLow(cards: Card[]): LowHand | null {
  let best: LowHand | null = null;
  if (cards.length < 5) return null;
  for (const c of combinations(cards, 5)) {
    const l = evaluateLow5(c);
    if (l && (!best || l.score < best.score)) best = l;
  }
  return best;
}

/** Omaha low: exactly two hole cards and three board cards. */
export function omahaLow(hole: Card[], board: Card[]): LowHand | null {
  if (board.length < 3) return null;
  let best: LowHand | null = null;
  for (const h of combinations(hole, 2))
    for (const b of combinations(board, 3)) {
      const l = evaluateLow5([...h, ...b]);
      if (l && (!best || l.score < best.score)) best = l;
    }
  return best;
}
