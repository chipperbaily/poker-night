/**
 * Turns a finished hand into a big, dramatic showdown call-out:
 * what won, why (kicker, higher pair, better category), how close it was,
 * and whether it was a suck-out or a cooler.
 */
import { Card, getVariant, CATEGORY_NAMES, GameState, HandCategory, rankChar, rankName, SUIT_SYMBOLS, wildRuleFor } from '../engine';

const cardText = (c: Card) => `${rankChar(c.rank).replace('T', '10')}${SUIT_SYMBOLS[c.suit]}`;

export type Margin = 'tie' | 'razor' | 'close' | 'clear' | 'crushing';

export interface Drama {
  headline: string; // big text, e.g. "FULL HOUSE!"
  subline: string; // e.g. "Decided by the kicker: King beats Queen"
  margin: Margin | null;
  /** 0..100, how close the showdown was (100 = dead even). */
  closeness: number | null;
  tag: 'uncontested' | 'split' | 'kicker' | 'suckout' | 'cooler' | 'higher' | 'beats';
}

export const MARGIN_LABEL: Record<Margin, string> = {
  tie: 'Split pot: identical hands',
  razor: 'Razor-thin',
  close: 'Close',
  clear: 'Clear edge',
  crushing: 'Not close',
};

export function describeShowdown(game: GameState): Drama | null {
  const h = game.hand;
  const r = h?.result;
  if (!h || !r) return null;
  const name = (i: number) => game.seats[i].name;
  const pot = r.pots[0];

  if (r.reason === 'uncontested') {
    return {
      headline: `${name(pot.winners[0])} takes it`,
      subline: 'Everyone else folded.',
      margin: null,
      closeness: null,
      tag: 'uncontested',
    };
  }

  if (pot.lowWinners) {
    // Hi-Lo: who took which half.
    const hiWin = r.hands.filter((x) => pot.winners.includes(x.seat)).sort((a, b) => b.hand.score - a.hand.score)[0];
    const lo = pot.lowWinners;
    const scoop = pot.winners.length === 1 && (lo.length === 0 || lo[0] === pot.winners[0]);
    if (scoop) {
      return {
        headline: lo.length ? 'SCOOP!' : 'NO LOW: HIGH TAKES IT ALL',
        subline: lo.length
          ? `${name(pot.winners[0])} wins both halves: high with ${hiWin.hand.description} and the low with ${pot.lowHand}`
          : `Nobody had five different cards 8 or lower, so ${name(pot.winners[0])}'s ${hiWin.hand.description} wins everything`,
        margin: null,
        closeness: null,
        tag: lo.length ? 'cooler' : 'beats',
      };
    }
    return {
      headline: 'SPLIT: HIGH AND LOW',
      subline: `High: ${pot.winningHand}. Low: ${lo.map(name).join(' and ')} with ${pot.lowHand}`,
      margin: null,
      closeness: null,
      tag: 'split',
    };
  }

  const handOf = (seat: number) => r.hands.find((x) => x.seat === seat)!;
  if (getVariant(game.config.variantId).lowball) return lowballDrama(game, pot.winners, pot.eligible.filter((x) => !pot.winners.includes(x)).map(handOf), handOf(pot.winners[0]));
  const winner = handOf(pot.winners[0]);
  const losers = pot.eligible.filter((s) => !pot.winners.includes(s)).map(handOf).sort((a, b) => b.hand.score - a.hand.score);
  const W = winner.hand;
  const cat = CATEGORY_NAMES[W.category].toUpperCase();

  if (pot.winners.length > 1) {
    return {
      headline: 'SPLIT POT!',
      subline: `${pot.winners.map(name).join(' and ')} both have ${W.description}`,
      margin: 'tie',
      closeness: 100,
      tag: 'split',
    };
  }
  const loser = losers[0];
  if (!loser) return null;
  const L = loser.hand;
  const wName = name(winner.seat);
  const lName = name(loser.seat);

  // Was the loser ahead before the last card(s)? That's a suck-out.
  const variant = getVariant(game.config.variantId);
  const wild = wildRuleFor(game.config, h);
  const boardAt = (n: number) => h.board.slice(0, n);
  const aheadOn = (n: number) =>
    h.board.length >= n && n >= 3 && variant.bestHand(loser.holeCards, boardAt(n), wild).score > variant.bestHand(winner.holeCards, boardAt(n), wild).score;
  const lastCard = h.board[h.board.length - 1];

  // Same hand name (two "Flush, Ace high"s): say which card decided it.
  const tieAt = W.description === L.description ? W.tiebreak.findIndex((x, k) => x !== L.tiebreak[k]) : -1;
  const decider = tieAt >= 0 ? `. ${wName}'s ${rankName(W.tiebreak[tieAt])} beats ${rankName(L.tiebreak[tieAt])}` : '';
  const catGap = W.category - L.category;
  let margin: Margin;
  let closeness: number;
  if (W.description === L.description) [margin, closeness] = ['razor', 95];
  else if (catGap === 0) [margin, closeness] = ['close', 80];
  else if (catGap === 1) [margin, closeness] = ['clear', 55];
  else [margin, closeness] = ['crushing', Math.max(5, 40 - catGap * 8)];

  if (h.board.length === 5 && aheadOn(4)) {
    return {
      headline: 'RIVER SUCK-OUT!',
      subline: `${lName} was ahead until the ${cardText(lastCard)} on the river gave ${wName} ${W.description}${decider}`,
      margin, closeness, tag: 'suckout',
    };
  }
  if (h.board.length === 5 && aheadOn(3)) {
    return {
      headline: 'CAME FROM BEHIND!',
      subline: `${lName} led on the flop, but ${wName} caught up with ${W.description}${decider}`,
      margin, closeness, tag: 'suckout',
    };
  }
  if (L.category >= HandCategory.Straight) {
    return {
      headline: 'COOLER!',
      subline: `${lName}'s ${L.description} ran into ${wName}'s ${W.description}${decider}`,
      margin, closeness, tag: 'cooler',
    };
  }
  if (W.description === L.description) {
    const i = W.tiebreak.findIndex((x, k) => x !== L.tiebreak[k]);
    return {
      headline: 'DECIDED BY THE KICKER!',
      subline: `Both had ${W.description}. ${wName}'s ${rankName(W.tiebreak[i])} beats ${rankName(L.tiebreak[i])}`,
      margin, closeness, tag: 'kicker',
    };
  }
  if (catGap === 0) {
    const what = W.category === HandCategory.OnePair ? 'HIGHER PAIR' : W.category === HandCategory.TwoPair ? 'BETTER TWO PAIR' : `BIGGER ${cat}`;
    return {
      headline: `${what} WINS!`,
      subline: `${wName}'s ${W.description} edges out ${lName}'s ${L.description}`,
      margin, closeness, tag: 'higher',
    };
  }
  return {
    headline: `${cat}${W.category >= HandCategory.Straight ? '!!' : '!'}`,
    subline: `${wName}'s ${W.description} beats ${lName}'s ${L.description}`,
    margin, closeness, tag: 'beats',
  };
}

/** Lowball games: the lowest hand wins, so the call-outs are about how low. */
function lowballDrama(game: GameState, winners: number[], losers: { seat: number; hand: { score: number; description: string; tiebreak: number[]; category: HandCategory; cards: Card[] } }[], winner: { seat: number; hand: { description: string; tiebreak: number[]; category: HandCategory; cards: Card[] } }): Drama {
  const v = getVariant(game.config.variantId);
  const name = (i: number) => game.seats[i].name;
  const W = winner.hand;
  const top = W.tiebreak[0];
  const lowWord = (x: number) => (x === 1 ? 'ACE' : rankName(x).toUpperCase());
  if (winners.length > 1) {
    return { headline: 'SPLIT POT!', subline: `${winners.map(name).join(' and ')} both have ${W.description}`, margin: 'tie', closeness: 100, tag: 'split' };
  }
  let headline: string;
  if (v.id === 'badugi') headline = W.cards.length === 4 ? (top <= 4 ? 'THE PERFECT BADUGI!' : `${lowWord(top)}-HIGH BADUGI!`) : `${W.cards.length}-CARD HAND HOLDS UP!`;
  else if (W.category !== HandCategory.HighCard) headline = 'NOBODY MADE A LOW!';
  else if (v.id === 'razz' && top === 5) headline = 'THE WHEEL!';
  else if (v.id === 'deuce-seven' && W.tiebreak.join() === '7,5,4,3,2') headline = 'THE NUMBER ONE: 7-5-4-3-2!';
  else headline = `${lowWord(top)} LOW WINS!`;
  const L = [...losers].sort((a, b) => b.hand.score - a.hand.score)[0];
  if (!L) return { headline, subline: `${name(winner.seat)} wins with ${W.description}`, margin: null, closeness: null, tag: 'beats' };
  const why = v.explain?.(W as never, L.hand as never) ?? 'the lowest hand wins';
  const sameTop = L.hand.tiebreak[0] === top && L.hand.cards.length === W.cards.length && L.hand.category === W.category;
  const margin: Margin = sameTop ? 'razor' : Math.abs((L.hand.tiebreak[0] ?? 0) - top) <= 1 ? 'close' : 'clear';
  return {
    headline,
    subline: `${name(winner.seat)}'s ${W.description} beats ${name(L.seat)}'s ${L.hand.description}: ${why}`,
    margin,
    closeness: margin === 'razor' ? 90 : margin === 'close' ? 75 : 50,
    tag: sameTop ? 'kicker' : 'beats',
  };
}
