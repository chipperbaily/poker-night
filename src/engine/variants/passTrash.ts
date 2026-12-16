import { bestHand } from '../evaluator';
import { PokerVariant } from './types';

/** Pass the Trash (Anaconda style): seven cards, pass 3-2-1 to the left, keep five and roll them over one by one. */
export const passTheTrash: PokerVariant = {
  id: 'pass-trash',
  fun: true,
  name: 'Pass the Trash',
  summary: 'Seven cards each; pass three, then two, then one to your left; keep your best five and turn them over one at a time.',
  blurb: '7 cards, pass 3-2-1 to the left, keep 5, roll them up one by one.',
  rules: [
    'Blinds are posted and everyone gets seven cards face down. There is a betting round.',
    'The pass: everyone picks three cards to pass to the player on their left, all at the same time (you choose before you see what you get). Then two cards, then one. A betting round follows.',
    'Everyone throws away two cards, keeping the best five. Then the cards are "rolled up": one of your five is turned face up, then a betting round.',
    'Three more roll-ups follow, each with a betting round, so four of your five cards end up face up. The game turns your lowest cards over first, keeping your best card hidden for last.',
    'Showdown: the best five-card poker hand wins.',
    'Passing is where the fun is: keep what helps you, and try not to hand your neighbour what they need.',
  ],
  holeCards: 7,
  handRule: 'The best five-card poker hand from the five you keep.',
  maxPlayers: 7,
  usualBetting: 'fixed-limit',
  streets: [
    { name: 'deal', boardCards: 0 },
    { name: 'pass', boardCards: 0, pass: [3, 2, 1] },
    { name: 'roll1', boardCards: 0, discard: 2, reveal: 1 },
    { name: 'roll2', boardCards: 0, reveal: 1 },
    { name: 'roll3', boardCards: 0, reveal: 1 },
    { name: 'roll4', boardCards: 0, reveal: 1 },
  ],
  bigBetFromStreet: 2,
  bestHand: (hole, board) => bestHand([...hole, ...board]),
  talk: 'Pass the Trash (an Anaconda-style home game). Seven private cards each; players pass three, then two, then one card to the player on their left, keep their best five, and turn them face up one at a time with a betting round after each. High hand wins. Betting rounds: after the deal, after the passing, and after each of the four roll-ups. There is no flop, turn or river.',
  strategy: [
    'Pass cards that do nothing for you, but think about your neighbour: don\'t feed them a suit they are collecting.',
    'Hands are big in this game: after the passing, flushes and full houses are common. Two pair is rarely good.',
    'Watch the cards that roll over: the face-up cards tell you what the others are building.',
  ],
};
