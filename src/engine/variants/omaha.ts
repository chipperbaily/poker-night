import { Card } from '../cards';
import { combinations, EvaluatedHand, evaluate5 } from '../evaluator';
import { PokerVariant } from './types';
import { evaluate5Wild, WildRule } from '../wild';

/**
 * Omaha: four hole cards, same streets and board as Hold'em, but a hand must
 * use EXACTLY two hole cards and three board cards. Usually played pot-limit.
 */
export function omahaBestHand(hole: Card[], board: Card[], wild?: WildRule | null): EvaluatedHand {
  let best: EvaluatedHand | null = null;
  const boardSets = board.length >= 3 ? combinations(board, 3) : [board];
  for (const h of combinations(hole, 2)) {
    for (const b of boardSets) {
      if (h.length + b.length !== 5) continue;
      const e = wild ? evaluate5Wild([...h, ...b], wild) : evaluate5([...h, ...b]);
      if (!best || e.score > best.score) best = e;
    }
  }
  if (!best) throw new Error('Omaha needs at least 3 board cards to make a hand');
  return best;
}

export const omaha: PokerVariant = {
  id: 'omaha',
  name: 'Omaha',
  summary: 'Four cards each; use exactly two of them with three from the board.',
  rules: [
    'Played like Hold\'em (blinds, flop, turn, river), but everyone gets FOUR hole cards.',
    'Your hand must use exactly two of your hole cards and exactly three board cards. With four hearts on the board and one heart in your hand you do NOT have a flush.',
    'Usually played pot-limit: the most you can raise is the size of the pot.',
    'Hands run much closer than in Hold\'em, so strong draws and the nuts (the best possible hand) matter more.',
  ],
  holeCards: 4,
  usesExactlyTwoHoleCards: true,
  wildOk: true,
  streets: [
    { name: 'preflop', boardCards: 0 },
    { name: 'flop', boardCards: 3 },
    { name: 'turn', boardCards: 1 },
    { name: 'river', boardCards: 1 },
  ],
  bestHand: omahaBestHand,
};
