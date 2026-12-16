import { bestHand } from '../evaluator';
import { PokerVariant } from './types';

const best = (hole: Parameters<typeof bestHand>[0], board: Parameters<typeof bestHand>[0]) => bestHand([...hole, ...board]);

/** Pineapple: Hold'em with three hole cards; throw one away before the flop. */
export const pineapple: PokerVariant = {
  id: 'pineapple',
  fun: true,
  name: 'Pineapple',
  summary: "Hold'em with three hole cards: throw one away before the flop, then play on with two.",
  blurb: "3 cards each; throw one away before the flop, then it's Hold'em.",
  rules: [
    "Blinds are posted and everyone gets THREE face-down hole cards. The first betting round is just like Hold'em.",
    'Before the flop is dealt, everyone still in throws away one of their three cards, face down. Nobody gets a replacement.',
    "From then on it is Texas Hold'em: the flop, turn and river, with a betting round after each.",
    'At the showdown, make the best five-card hand from your two cards and the five on the board.',
    'The third card makes good starting hands more common, so expect stronger hands than in Hold\'em.',
  ],
  holeCards: 3,
  handRule: 'Best five of your two kept cards and the five on the board, in any mix.',
  maxPlayers: 7,
  usualBetting: 'no-limit',
  streets: [
    { name: 'preflop', boardCards: 0 },
    { name: 'flop', boardCards: 3, discard: 1 },
    { name: 'turn', boardCards: 1 },
    { name: 'river', boardCards: 1 },
  ],
  bestHand: best,
  talk: "Pineapple. Each player gets three private cards and throws one away before the flop; then it plays like Texas Hold'em with five shared cards. Betting rounds: preflop, flop, turn and river.",
  strategy: [
    'Keep the two cards that work best together: a pair, two high cards of one suit, or connected cards.',
    'With three cards, everyone holds better hands than in Hold\'em. Raise your best starts and fold the weak ones.',
    'The card you threw away is a card nobody else has: an ace you discarded makes others less likely to hold one.',
  ],
};

/** Crazy Pineapple: three hole cards; throw one away after the flop betting. */
export const crazyPineapple: PokerVariant = {
  id: 'crazy-pineapple',
  fun: true,
  name: 'Crazy Pineapple',
  summary: 'Three hole cards through the flop; throw one away before the turn.',
  blurb: '3 cards each; see the flop, then throw one away before the turn.',
  rules: [
    "Blinds are posted and everyone gets THREE face-down hole cards. Bet as in Hold'em.",
    'The flop comes and there is a betting round while you still hold all three cards.',
    'Then, before the turn, everyone still in throws away one card, face down, with no replacement.',
    "The turn and river follow, with a betting round after each, just like Hold'em.",
    'At the showdown, make the best five-card hand from your two cards and the five on the board.',
    'Seeing the flop with three cards makes big hands and big draws much more common: be careful with one pair.',
  ],
  holeCards: 3,
  handRule: 'Best five of your two kept cards and the five on the board, in any mix.',
  maxPlayers: 7,
  usualBetting: 'no-limit',
  streets: [
    { name: 'preflop', boardCards: 0 },
    { name: 'flop', boardCards: 3 },
    { name: 'turn', boardCards: 1, discard: 1 },
    { name: 'river', boardCards: 1 },
  ],
  bestHand: best,
  talk: "Crazy Pineapple. Each player gets three private cards, sees the flop with all three, and throws one away before the turn; then it plays like Texas Hold'em. Betting rounds: preflop, flop, turn and river.",
  strategy: [
    'Pick the discard after the flop: keep the two cards that make your best hand or your best draw with the board.',
    'Everyone sees the flop with three cards, so sets, two pair and flush draws come up a lot. Top pair is often not enough.',
    'Starting hands with three cards that work together (a pair plus a suited card, three connected cards) are the strongest.',
  ],
};
