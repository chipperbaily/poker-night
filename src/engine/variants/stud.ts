import { bestHandWild } from '../wild';
import { PokerVariant } from './types';

/** Seven Card Stud: no community cards; each player gets 3 face down and 4 face up over five betting rounds. */
export const sevenCardStud: PokerVariant = {
  id: 'stud',
  name: 'Seven Card Stud',
  summary: 'No shared cards: seven cards each, four of them face up. Best five of your seven wins.',
  rules: [
    'Everyone antes. Each player gets two cards face down and one face up ("third street").',
    'The lowest face-up card must start the betting with a small forced bet, the bring-in (ties are broken by suit: clubs, diamonds, hearts, spades). The next player may call it or "complete" to a full bet.',
    'Fourth, fifth and sixth street: one more face-up card each, then a betting round. The best hand showing bets first.',
    'Seventh street (the river): a last card face down, then the final betting round.',
    'Make the best five-card hand from your seven. Watch the other players\' face-up cards: they tell you what they could have, and which of your outs are already gone.',
    'Usually played fixed limit: small bets on 3rd and 4th street, big bets after.',
  ],
  holeCards: 0,
  maxPlayers: 7,
  forcedBets: 'bring-in',
  streets: [
    { name: 'third', boardCards: 0, downCards: 2, upCards: 1 },
    { name: 'fourth', boardCards: 0, upCards: 1 },
    { name: 'fifth', boardCards: 0, upCards: 1 },
    { name: 'sixth', boardCards: 0, upCards: 1 },
    { name: 'seventh', boardCards: 0, downCards: 1 },
  ],
  bigBetFromStreet: 2,
  wildOk: true,
  bestHand: (hole, board, wild) => bestHandWild([...hole, ...board], wild),
};
