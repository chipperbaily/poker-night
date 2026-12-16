import { bestHand } from '../evaluator';
import { PokerVariant } from './types';

export const texasHoldem: PokerVariant = {
  id: 'holdem',
  name: "Texas Hold'em",
  holeCards: 2,
  streets: [
    { name: 'preflop', boardCards: 0 },
    { name: 'flop', boardCards: 3 },
    { name: 'turn', boardCards: 1 },
    { name: 'river', boardCards: 1 },
  ],
  bestHand: (hole, board) => bestHand([...hole, ...board]),
};
