import { evaluateBadugi, explainLowball } from '../lowball';
import { PokerVariant } from './types';

/** Badugi: four cards, three draws; the best hand has four different suits and four different low ranks. */
export const badugi: PokerVariant = {
  id: 'badugi',
  fun: true,
  name: 'Badugi',
  summary: 'Four cards and three draws. Aim for four LOW cards of four different suits (a "badugi").',
  blurb: '4 cards, three draws. Four low cards of four different suits win.',
  rules: [
    'Blinds are posted and everyone gets four cards face down. No shared cards.',
    'There are three draws, each after a betting round: throw away any number of cards and get new ones. A last betting round follows the third draw.',
    'A "badugi" is four cards with four different suits and four different ranks. Any badugi beats any three-card hand.',
    'If you have two cards of the same suit or rank, only one of them counts: your hand is the biggest set of cards with no suit or rank repeated.',
    'Aces are low. Among hands with the same number of cards, the lowest top card wins: 8-5-3-A beats 8-6-2-A, and K-Q-J-T badugi still beats any three-card hand. The best hand is 4-3-2-A of four suits.',
    'Usually played fixed limit: small bets for the first two rounds, big bets after the second draw.',
  ],
  holeCards: 4,
  maxPlayers: 7,
  usualBetting: 'fixed-limit',
  lowball: true,
  handRule: 'Your four cards: the most cards with no suit or rank repeated wins, then the lowest top card (aces low).',
  streets: [
    { name: 'predraw', boardCards: 0 },
    { name: 'draw1', boardCards: 0, draw: 4 },
    { name: 'draw2', boardCards: 0, draw: 4 },
    { name: 'draw3', boardCards: 0, draw: 4 },
  ],
  bigBetFromStreet: 2,
  bestHand: (hole) => evaluateBadugi(hole.slice(0, 4)),
  explain: (w, l) => explainLowball(w, l, 'badugi'),
  talk: 'Badugi. Four private cards each, three draws, no shared cards. The best hand is four LOW cards of four different suits and ranks (a "badugi"); a badugi beats any three-card hand, aces are low, and the best is 4-3-2-A. Talk about badugis, "three-card" hands, "drawing one" and "pat", not pairs, flushes or straights. Betting rounds: before the first draw and after each of the three draws. There is no flop, turn or river.',
  strategy: [
    'Good starts are three cards of different suits, all 5 or lower, or any badugi with a low top card.',
    'Late in the hand, a rough badugi (say K-high) is still a made hand that beats everyone who missed their draw.',
    'Count the draws: a player who draws one card three times often misses. Standing pat with a weak badugi can win a lot.',
  ],
};
