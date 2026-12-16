import { evaluateDeuceSeven, explainLowball } from '../lowball';
import { PokerVariant } from './types';

/** 2-7 Triple Draw: deuce-to-seven lowball with three draws. */
export const deuceSeven: PokerVariant = {
  id: 'deuce-seven',
  fun: true,
  name: '2-7 Triple Draw',
  summary: 'Five cards each and three draws; the LOWEST hand wins, and straights, flushes and aces count against you.',
  blurb: '5 cards, three draws. Lowest wins; straights and flushes are bad.',
  rules: [
    'Blinds are posted and everyone gets five cards face down. No shared cards.',
    'There are three draws. Before each one, a betting round; at each draw you may throw away any number of cards and get new ones. A last betting round follows the third draw.',
    'The LOWEST hand wins. Aces are always HIGH, and straights and flushes count against you, so the best hand is 7-5-4-3-2 of mixed suits (the "number one").',
    'Pairs are bad. Hands with no pair are compared from the top card down: any 7-high hand beats any 8-high hand, and 8-6-5-4-2 beats 8-7-4-3-2.',
    'Keeping all your cards is "standing pat". How many cards someone draws tells you how close they are.',
    'Usually played fixed limit: small bets for the first two rounds, big bets after the second draw.',
  ],
  holeCards: 5,
  maxPlayers: 7,
  usualBetting: 'fixed-limit',
  lowball: true,
  handRule: 'Your five cards after the last draw. The LOWEST hand wins: aces are high, and pairs, straights and flushes count against you.',
  streets: [
    { name: 'predraw', boardCards: 0 },
    { name: 'draw1', boardCards: 0, draw: 5 },
    { name: 'draw2', boardCards: 0, draw: 5 },
    { name: 'draw3', boardCards: 0, draw: 5 },
  ],
  bigBetFromStreet: 2,
  bestHand: (hole) => evaluateDeuceSeven(hole.slice(0, 5)),
  explain: (w, l) => explainLowball(w, l, '27'),
  talk: '2-7 Triple Draw (deuce-to-seven lowball). Five private cards each, three draws to swap cards, no shared cards. The LOWEST hand wins: aces are high, pairs, straights and flushes are bad, and the best hand is 7-5-4-3-2 (the "number one"). Talk about lows ("seven low", "eight-six", "rough nine", "drawing one", "pat"), not high hands. Betting rounds: before the first draw and after each of the three draws. There is no flop, turn or river.',
  strategy: [
    'Start with hands that have a 2 and three other cards 8 or lower, all different. Aces are high here, so an ace is a bad card.',
    'Drawing one card to a smooth hand is strong; drawing three after the first draw is usually throwing money away.',
    'Count your opponents\' draws: someone who stands pat early usually has a made hand, so you need to beat it, not just improve.',
  ],
};
