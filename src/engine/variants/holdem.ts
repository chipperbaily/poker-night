import { bestHandWild } from '../wild';
import { PokerVariant } from './types';

export const texasHoldem: PokerVariant = {
  id: 'holdem',
  name: "Texas Hold'em",
  summary: 'Two cards each, five shared cards. Make the best five-card hand from any of the seven.',
  rules: [
    'Two players post the small and big blinds, then everyone gets two face-down cards (hole cards).',
    'Betting round 1 (preflop), starting left of the big blind.',
    'The flop: three shared cards face up, then a betting round. The turn: a fourth card, then betting. The river: a fifth card, then the last betting round.',
    'Showdown: players still in show their cards. Each uses any five of their seven cards (two hole + five board). You may even use all five board cards ("playing the board").',
    'Best hand wins the pot; identical hands split it. Suits never break a tie.',
  ],
  holeCards: 2,
  streets: [
    { name: 'preflop', boardCards: 0 },
    { name: 'flop', boardCards: 3 },
    { name: 'turn', boardCards: 1 },
    { name: 'river', boardCards: 1 },
  ],
  wildOk: true,
  bestHand: (hole, board, wild) => bestHandWild([...hole, ...board], wild),
};
