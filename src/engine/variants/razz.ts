import { evaluateRazz, explainLowball, lowValue, razzShowing } from '../lowball';
import { PokerVariant } from './types';

const SUIT_ORDER: Record<string, number> = { c: 0, d: 1, h: 2, s: 3 };

/** Razz: Seven Card Stud where the lowest hand wins (ace-to-five: aces low, straights and flushes don't count). */
export const razz: PokerVariant = {
  id: 'razz',
  fun: true,
  name: 'Razz',
  summary: 'Seven Card Stud played for LOW: the lowest five cards win. Aces are low; straights and flushes don\'t count.',
  blurb: '7 cards each, some face up. The LOWEST hand wins.',
  rules: [
    'Dealt like Seven Card Stud: everyone antes and gets two cards face down and one face up, then three more face up and a last one face down, with a betting round after each.',
    'The lowest hand wins. Make the lowest five-card hand from your seven cards. Aces are always low, and straights and flushes don\'t count against you.',
    'Pairs are bad. The best possible hand is 5-4-3-2-A (the wheel). Hands are compared from the top card down: 7-5-4-2-A beats 8-4-3-2-A, and 7-6-4-3-2 loses to 7-5-4-3-2.',
    'The HIGHEST face-up card must start the betting with the bring-in (a king is the worst card; ties: spades highest). After that, the best low showing acts first.',
    'Watch the face-up cards: a player showing small, unpaired cards is doing well; one who catches a king or a pair is in trouble.',
    'Usually played fixed limit: small bets on 3rd and 4th street, big bets after.',
  ],
  holeCards: 0,
  maxPlayers: 7,
  usualBetting: 'fixed-limit',
  forcedBets: 'bring-in',
  lowball: true,
  handRule: 'The LOWEST five of your seven cards wins. Aces are low; pairs count against you; straights and flushes don\'t count.',
  streets: [
    { name: 'third', boardCards: 0, downCards: 2, upCards: 1 },
    { name: 'fourth', boardCards: 0, upCards: 1 },
    { name: 'fifth', boardCards: 0, upCards: 1 },
    { name: 'sixth', boardCards: 0, upCards: 1 },
    { name: 'seventh', boardCards: 0, downCards: 1 },
  ],
  bigBetFromStreet: 2,
  bestHand: (hole, board) => evaluateRazz([...hole, ...board]),
  explain: (w, l) => explainLowball(w, l, 'razz'),
  // The highest card brings it in; with equal ranks, spades are highest.
  bringInValue: (c) => -(lowValue(c.rank) * 4 + SUIT_ORDER[c.suit]),
  showingScore: razzShowing,
  talk: 'Razz (Seven Card Stud played for low). No shared cards; seven cards each, four of them face up. The LOWEST hand wins: aces are low, pairs are bad, straights and flushes do not count, and the best hand is 5-4-3-2-A, the wheel. Talk about lows ("seven low", "rough eight", "smooth six", "bricked with a king"), not high hands. Betting rounds: third to seventh street. There is no flop or turn.',
  strategy: [
    'Start with three cards 8 or lower, all different. Three small cards with an ace or a 2 are the best starts.',
    'Watch the other face-up cards: the low cards you need may already be showing in other hands.',
    'If you are showing a better low than your opponent, bet: they will often fold when they catch a high card ("brick").',
  ],
};
