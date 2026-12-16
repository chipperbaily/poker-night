import { bestHandWild } from '../wild';
import { PokerVariant } from './types';

/** Five Card Draw: five cards each, one betting round, swap cards once, another betting round. */
export const fiveCardDraw: PokerVariant = {
  id: 'draw',
  name: 'Five Card Draw',
  summary: 'The classic home game: five cards each, swap some once, best hand wins.',
  rules: [
    'Blinds are posted and everyone gets five cards face down. No shared cards.',
    'First betting round, starting left of the big blind.',
    'The draw: each player still in throws away any number of cards (0 to 5) and gets replacements. Keeping all five is "standing pat". How many cards someone takes is a clue to their hand.',
    'Second betting round, starting left of the dealer, then showdown. Best five-card hand wins.',
    'Usually played fixed limit (bigger bets after the draw) or no limit.',
  ],
  holeCards: 5,
  maxPlayers: 7,
  streets: [
    { name: 'predraw', boardCards: 0 },
    { name: 'draw', boardCards: 0, draw: 5 },
  ],
  bigBetFromStreet: 1,
  wildOk: true,
  bestHand: (hole, board, wild) => bestHandWild([...hole, ...board], wild),
};
