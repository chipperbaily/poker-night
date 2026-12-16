import { omahaLow } from '../lowHand';
import { omahaBestHand } from './omaha';
import { PokerVariant } from './types';

/** Omaha Hi-Lo (Omaha/8): Omaha where each pot is split between the best high and the best eight-or-better low. */
export const omahaHiLo: PokerVariant = {
  id: 'omaha-hilo',
  name: 'Omaha Hi-Lo',
  summary: 'Omaha where the pot splits between the best high hand and the best low (8 or better).',
  rules: [
    'Dealt and bet like Omaha: four hole cards, and every hand uses exactly two of them with three board cards.',
    'At showdown the pot is split in half: one half for the best HIGH hand, the other for the best LOW hand.',
    'A low must be five different cards all 8 or lower, with aces counting low. 8-6-4-2-A beats 8-7-3-2-A; the best possible low is 5-4-3-2-A (the "wheel").',
    'Straights and flushes don\'t spoil a low, so one hand can win both halves ("scoop").',
    'You may use different pairs of your hole cards for your high and your low.',
    'If nobody has a qualifying low, the best high hand wins the whole pot.',
  ],
  holeCards: 4,
  usesExactlyTwoHoleCards: true,
  streets: [
    { name: 'preflop', boardCards: 0 },
    { name: 'flop', boardCards: 3 },
    { name: 'turn', boardCards: 1 },
    { name: 'river', boardCards: 1 },
  ],
  bestHand: omahaBestHand,
  lowHand: omahaLow,
};
