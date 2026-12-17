/**
 * Blackjack, just for fun: you against the dealer. Not poker, so it has its own small, pure
 * state machine and never touches GameState.
 *
 * House rules: six decks, reshuffled when three quarters are used; the dealer stands on all 17s
 * (soft 17 too) and peeks for blackjack under an ace or ten; blackjack pays 3 to 2; double on any
 * first two cards (also after a split); split a pair (any two ten-value cards count as a pair)
 * up to four hands; split aces get one card each, and 21 on them is not a blackjack. No insurance
 * or surrender.
 */
import { Card, fullDeck, Rank, shuffle } from './cards';
import { Rng } from './rng';

export const BJ_DECKS = 6;
export const BJ_MIN_BET = 5;
export const BJ_MAX_HANDS = 4;

export type BjOutcome = 'blackjack' | 'win' | 'push' | 'lose' | 'bust';

export interface BjHand {
  cards: Card[];
  /** Money on this hand (doubled hands hold twice the bet). */
  bet: number;
  doubled: boolean;
  /** Finished: stood, bust, 21, doubled, or a split ace. */
  done: boolean;
  /** Came from splitting (so two cards making 21 is just 21, not a blackjack). */
  split: boolean;
  outcome?: BjOutcome;
  /** What came back to your bank for this hand (stake included): 0 when lost. */
  payout?: number;
}

export interface BjState {
  shoe: Card[];
  rngState: number;
  bank: number;
  /** Your hands this round (more than one after a split). */
  hands: BjHand[];
  /** The hand you're playing now. */
  active: number;
  dealer: Card[];
  /** 'bet': waiting for a bet. 'play': your turn. 'done': round over (dealer's cards all shown). */
  phase: 'bet' | 'play' | 'done';
  /** Set when the shoe was reshuffled for this round. */
  shuffled?: boolean;
}

/** A card's blackjack value, with aces as 1 (handValue makes one of them 11 when that helps). */
const points = (r: Rank) => (r === 14 ? 1 : r >= 10 ? 10 : r);

/** Total of a hand, and whether an ace is counting as 11 ("soft"). */
export function handValue(cards: Card[]): { total: number; soft: boolean } {
  let total = 0;
  let aces = 0;
  for (const c of cards) {
    total += points(c.rank);
    if (c.rank === 14) aces++;
  }
  const soft = aces > 0 && total + 10 <= 21;
  return { total: soft ? total + 10 : total, soft };
}

export const isBlackjack = (cards: Card[]) => cards.length === 2 && handValue(cards).total === 21;

function freshShoe(rng: Rng): Card[] {
  const decks: Card[] = [];
  for (let d = 0; d < BJ_DECKS; d++) decks.push(...fullDeck());
  return shuffle(decks, rng);
}

export function newBlackjack(seed: number, bank: number): BjState {
  const rng = new Rng(seed);
  const shoe = freshShoe(rng);
  return { shoe, rngState: rng.state, bank, hands: [], active: 0, dealer: [], phase: 'bet' };
}

/** Take the top card of the shoe (mutates the clone given). */
function take(s: BjState): Card {
  const c = s.shoe.pop();
  if (!c) throw new Error('shoe empty');
  return c;
}

const clone = (s: BjState): BjState => ({ ...s, shoe: s.shoe.slice(), dealer: s.dealer.slice(), hands: s.hands.map((h) => ({ ...h, cards: h.cards.slice() })) });

/** Start a round with this bet. */
export function bjDeal(state: BjState, bet: number): BjState {
  if (state.phase === 'play') throw new Error('Finish this hand first');
  if (!Number.isInteger(bet) || bet < BJ_MIN_BET) throw new Error(`The smallest bet is $${BJ_MIN_BET}`);
  if (bet > state.bank) throw new Error("You don't have that much");
  const s = clone(state);
  s.shuffled = false;
  // Reshuffle when a quarter of the shoe is left (the "cut card").
  if (s.shoe.length < (BJ_DECKS * 52) / 4) {
    const rng = new Rng(s.rngState);
    s.shoe = freshShoe(rng);
    s.rngState = rng.state;
    s.shuffled = true;
  }
  s.bank -= bet;
  const mine = [take(s)];
  s.dealer = [take(s)];
  mine.push(take(s));
  s.dealer.push(take(s));
  s.hands = [{ cards: mine, bet, doubled: false, done: false, split: false }];
  s.active = 0;
  s.phase = 'play';
  // Blackjack for you or (on a peek) the dealer ends the round at once.
  if (isBlackjack(mine) || isBlackjack(s.dealer)) return settle(s);
  return s;
}

export interface BjMoves {
  hit: boolean;
  stand: boolean;
  double: boolean;
  split: boolean;
}

export function bjMoves(s: BjState): BjMoves {
  if (s.phase !== 'play') return { hit: false, stand: false, double: false, split: false };
  const h = s.hands[s.active];
  const two = h.cards.length === 2;
  const pair = two && points(h.cards[0].rank) === points(h.cards[1].rank);
  return {
    hit: true,
    stand: true,
    double: two && s.bank >= h.bet,
    split: pair && s.hands.length < BJ_MAX_HANDS && s.bank >= h.bet,
  };
}

/** Move on to the next unfinished hand, or let the dealer play when all are done. */
function next(s: BjState): BjState {
  const h = s.hands[s.active];
  if (!h.done && handValue(h.cards).total >= 21) h.done = true;
  if (!h.done) return s;
  while (s.active < s.hands.length && s.hands[s.active].done) {
    s.active++;
    // A hand made by a split gets its second card when you reach it.
    const nh = s.hands[s.active];
    if (nh && nh.cards.length === 1) {
      nh.cards.push(take(s));
      if (nh.cards[0].rank === 14 || handValue(nh.cards).total === 21) nh.done = true;
    }
  }
  if (s.active >= s.hands.length) {
    s.active = s.hands.length - 1;
    return settle(s);
  }
  return s;
}

export function bjHit(state: BjState): BjState {
  if (!bjMoves(state).hit) throw new Error("You can't hit now");
  const s = clone(state);
  s.hands[s.active].cards.push(take(s));
  return next(s);
}

export function bjStand(state: BjState): BjState {
  if (!bjMoves(state).stand) throw new Error("You can't stand now");
  const s = clone(state);
  s.hands[s.active].done = true;
  return next(s);
}

/** Double your bet, take exactly one more card, and stand. */
export function bjDouble(state: BjState): BjState {
  if (!bjMoves(state).double) throw new Error("You can't double now");
  const s = clone(state);
  const h = s.hands[s.active];
  s.bank -= h.bet;
  h.bet *= 2;
  h.doubled = true;
  h.cards.push(take(s));
  h.done = true;
  return next(s);
}

/** Split a pair into two hands, each with the original bet. */
export function bjSplit(state: BjState): BjState {
  if (!bjMoves(state).split) throw new Error("You can't split now");
  const s = clone(state);
  const h = s.hands[s.active];
  s.bank -= h.bet;
  const second: BjHand = { cards: [h.cards.pop()!], bet: h.bet, doubled: false, done: false, split: true };
  h.split = true;
  h.cards.push(take(s));
  s.hands.splice(s.active + 1, 0, second);
  // Split aces get one card each and no more.
  if (h.cards[0].rank === 14) h.done = true;
  return next(s);
}

/** The dealer plays out (unless every hand is already bust) and every hand is paid. */
function settle(s: BjState): BjState {
  const live = s.hands.some((h) => handValue(h.cards).total <= 21 && !(isBlackjack(h.cards) && !h.split));
  if (live && !isBlackjack(s.dealer)) while (handValue(s.dealer).total < 17) s.dealer.push(take(s));
  const d = handValue(s.dealer).total;
  const dealerBj = isBlackjack(s.dealer);
  for (const h of s.hands) {
    const v = handValue(h.cards).total;
    const bj = isBlackjack(h.cards) && !h.split;
    let outcome: BjOutcome;
    if (v > 21) outcome = 'bust';
    else if (bj && dealerBj) outcome = 'push';
    else if (bj) outcome = 'blackjack';
    else if (dealerBj) outcome = 'lose';
    else if (d > 21 || v > d) outcome = 'win';
    else if (v === d) outcome = 'push';
    else outcome = 'lose';
    h.outcome = outcome;
    h.done = true;
    // Blackjack pays 3 to 2 (rounded down to whole dollars), a win 1 to 1, a push returns the bet.
    h.payout = outcome === 'blackjack' ? h.bet + Math.floor((h.bet * 3) / 2) : outcome === 'win' ? 2 * h.bet : outcome === 'push' ? h.bet : 0;
    s.bank += h.payout;
  }
  s.phase = 'done';
  return s;
}

/** Net result of the round just played (winnings minus stakes). */
export function roundNet(s: BjState): number {
  return s.hands.reduce((a, h) => a + (h.payout ?? 0) - h.bet, 0);
}

export type BjAdvice = 'hit' | 'stand' | 'double' | 'split';

/**
 * Basic strategy for these rules (six decks, dealer stands on soft 17, double after split):
 * the move that loses least in the long run, for the "What should I do?" hint.
 */
export function basicStrategy(s: BjState): BjAdvice | null {
  if (s.phase !== 'play') return null;
  const m = bjMoves(s);
  const h = s.hands[s.active];
  const up = points(s.dealer[0].rank) === 1 ? 11 : points(s.dealer[0].rank);
  const { total, soft } = handValue(h.cards);
  const dbl = (fallback: BjAdvice): BjAdvice => (m.double ? 'double' : fallback);
  if (m.split) {
    const p = points(h.cards[0].rank);
    if (p === 1 || p === 8) return 'split';
    if ((p === 2 || p === 3 || p === 7) && up <= 7) return 'split';
    if (p === 6 && up <= 6) return 'split';
    if (p === 4 && (up === 5 || up === 6)) return 'split';
    if (p === 9 && up <= 9 && up !== 7) return 'split';
  }
  if (soft) {
    if (total >= 19) return 'stand';
    if (total === 18) return up >= 3 && up <= 6 ? dbl('stand') : up <= 8 ? 'stand' : 'hit';
    if (total === 17) return up >= 3 && up <= 6 ? dbl('hit') : 'hit';
    if (total >= 15) return up >= 4 && up <= 6 ? dbl('hit') : 'hit';
    return up >= 5 && up <= 6 ? dbl('hit') : 'hit';
  }
  if (total >= 17) return 'stand';
  if (total >= 13) return up <= 6 ? 'stand' : 'hit';
  if (total === 12) return up >= 4 && up <= 6 ? 'stand' : 'hit';
  if (total === 11) return dbl('hit');
  if (total === 10) return up <= 9 ? dbl('hit') : 'hit';
  if (total === 9) return up >= 3 && up <= 6 ? dbl('hit') : 'hit';
  return 'hit';
}

export const BLACKJACK_RULES = [
  'Not poker: you play against the dealer, not the other players. Get closer to 21 than the dealer without going over.',
  'Number cards count their number, J, Q and K count 10, and an ace counts 1 or 11, whichever helps. A hand with an ace counting 11 is "soft".',
  'Place your bet, then you and the dealer get two cards each. One of the dealer\'s cards is face down.',
  'An ace with a ten-value card as your first two cards is a "blackjack". It pays 3 to 2 (bet $10, win $15) unless the dealer has one too.',
  'Hit: take another card. Stand: keep what you have. Going over 21 is a "bust" and loses at once.',
  'Double: on your first two cards, double the bet, take exactly one more card, and stand.',
  'Split: two cards of the same value (two 8s, or any two tens and faces) become two hands with a bet each. Split aces get one card each.',
  'Then the dealer turns over the hidden card and must hit until reaching 17 or more (the dealer stands on soft 17). Beat the dealer\'s total, or have the dealer bust, to win even money. A tie ("push") gives your bet back.',
  'Six decks are shuffled together and reshuffled when three quarters are used. No insurance or surrender here.',
];
