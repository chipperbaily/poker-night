import { omahaLow } from '../lowHand';
import { omahaBestHand } from './omaha';
import { PokerVariant } from './types';

/** Big O: five-card Omaha Hi-Lo. */
export const bigO: PokerVariant = {
  id: 'big-o',
  fun: true,
  name: 'Big O',
  summary: 'Omaha Hi-Lo with FIVE hole cards: still use exactly two of them, and the pot splits high and low.',
  blurb: '5 cards each: use exactly 2, plus 3 from the board. Split high/low.',
  rules: [
    'Played like Omaha Hi-Lo (blinds, flop, turn, river), but everyone gets FIVE hole cards.',
    'Your hand must use exactly two of your hole cards and exactly three board cards, for the high and for the low.',
    'The pot splits in half: one half to the best high hand, the other to the best low (five different cards, all 8 or lower, aces low).',
    'If nobody makes a qualifying low, the best high hand wins it all. One hand can win both halves ("scoop").',
    'With five cards each, the winning hands are very strong: aim for the nuts.',
    'Usually played pot-limit.',
  ],
  holeCards: 5,
  maxPlayers: 7,
  usualBetting: 'pot-limit',
  usesExactlyTwoHoleCards: true,
  streets: [
    { name: 'preflop', boardCards: 0 },
    { name: 'flop', boardCards: 3 },
    { name: 'turn', boardCards: 1 },
    { name: 'river', boardCards: 1 },
  ],
  bestHand: omahaBestHand,
  lowHand: omahaLow,
  talk: 'Big O (five-card Omaha Hi-Lo). Five private cards each, five shared cards; a hand uses exactly two private cards and three shared ones. The pot can be split between the best high and best low hand. Betting rounds: preflop, flop, turn and river.',
  strategy: [
    'Starting hands with A-2 or A-3 plus high cards that work together are the best: they can scoop both halves.',
    'With five cards each, someone usually has the nut low and a strong high. Draw to the best hand, not just a good one.',
    "If the board can't make a low (three cards above 8), the high hand takes everything: tighten up your low-only hands.",
  ],
};
