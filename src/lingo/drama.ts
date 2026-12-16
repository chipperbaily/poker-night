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
      subline: `${lName} was ahead until the ${cardText(lastCard)} on the river gave ${wName} ${W.description}`,
      margin, closeness, tag: 'suckout',
    };
  }
  if (h.board.length === 5 && aheadOn(3)) {
    return {
      headline: 'CAME FROM BEHIND!',
      subline: `${lName} led on the flop, but ${wName} caught up with ${W.description}`,
      margin, closeness, tag: 'suckout',
    };
  }
  if (L.category >= HandCategory.Straight) {
    return {
      headline: 'COOLER!',
      subline: `${lName}'s ${L.description} ran into ${wName}'s ${W.description}`,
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
