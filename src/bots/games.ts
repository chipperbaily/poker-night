/**
 * Per-game knowledge for the bots, on integer cards (0..51: rank = (c >> 2) + 2,
 * suit = c & 3) so simulations stay fast:
 *  - how to score a hand (high, and low for Hi-Lo)
 *  - how good a starting hand is
 *  - which cards to throw away in Five Card Draw
 *  - a Monte Carlo equity estimate that works for every game
 */
import { fastScore, fastScoreWild, JOKER_INT, omahaFastScore, wildFlags } from '../engine';
import type { WildRule } from '../engine';
import { getVariant, isDrawGame, isStudGame } from '../engine';
import { omahaPercentile, preflopPercentile } from './preflop';
import {
  badugiDiscards, badugiHi, bigOHi, bigOLo, deuceSevenDiscards, deuceSevenHi, keepBest, moreStartPercentile, passPick, pineappleDiscard, pineappleHi, razzHi,
} from './moreGames';

const CAT = 15 ** 5;

// ---------------------------------------------------------------- scoring

/** Short Deck category order: trips beat straights, flushes beat full houses. */
const SD_ORDER = [0, 1, 2, 4, 3, 6, 5, 7, 8]; // index = standard category
const five = new Int32Array(5);
const SD_WHEEL = (1 << 14) | (1 << 6) | (1 << 7) | (1 << 8) | (1 << 9);

function shortDeck5(c: ArrayLike<number>): number {
  const s = fastScore(c, 5);
  let cat = Math.floor(s / CAT);
  let tb = s % CAT;
  let mask = 0;
  for (let i = 0; i < 5; i++) mask |= 1 << ((c[i] >> 2) + 2);
  if (mask === SD_WHEEL && cat < 4) {
    cat = 4; // A-6-7-8-9 straight
    tb = 9 * 15 ** 4;
  } else if (mask === SD_WHEEL && cat === 5) {
    cat = 8;
    tb = 9 * 15 ** 4;
  }
  return SD_ORDER[cat] * CAT + tb;
}

/** Best Short Deck score from up to 7 cards. */
export function shortDeckScore(cards: ArrayLike<number>, n = cards.length): number {
  let best = -1;
  for (let a = 0; a < n - 4; a++)
    for (let b = a + 1; b < n - 3; b++)
      for (let c = b + 1; c < n - 2; c++)
        for (let d = c + 1; d < n - 1; d++)
          for (let e = d + 1; e < n; e++) {
            five[0] = cards[a];
            five[1] = cards[b];
            five[2] = cards[c];
            five[3] = cards[d];
            five[4] = cards[e];
            const s = shortDeck5(five);
            if (s > best) best = s;
          }
  return best;
}

import { lowVal, omahaLowScore } from './lowScores';
export { omahaLowScore };

export interface GameScorer {
  /** Board cards dealt in total (5 for flop games, 0 for Stud and Draw). */
  boardSize: number;
  /** Cards each player ends up with privately. */
  privateSize: number;
  /** The deck's cards. */
  deck: number[];
  hi(priv: ArrayLike<number>, board: ArrayLike<number>): number;
  /** Hi-Lo games only. */
  lo?(priv: ArrayLike<number>, board: ArrayLike<number>): number;
}

const FULL_DECK = Array.from({ length: 52 }, (_, i) => i);
const SHORT_DECK = FULL_DECK.filter((c) => (c >> 2) + 2 >= 6);
const seven = new Int32Array(7);

function holdemHi(priv: ArrayLike<number>, board: ArrayLike<number>): number {
  seven[0] = priv[0];
  seven[1] = priv[1];
  for (let i = 0; i < board.length; i++) seven[i + 2] = board[i];
  return fastScore(seven, 2 + board.length);
}

/** Wild-card games: every hand is scored with the wilds standing in for whatever helps most. */
function wildScorer(variantId: string, wild: WildRule): GameScorer {
  const flags = wildFlags(wild)!;
  const deck = wild.joker ? [...FULL_DECK, JOKER_INT] : FULL_DECK;
  const buf = new Int32Array(9);
  const score = (n: number) => fastScoreWild(buf, n, flags, wild.bug);
  const all = (p: ArrayLike<number>, b: ArrayLike<number>, np: number) => {
    for (let i = 0; i < np; i++) buf[i] = p[i];
    for (let i = 0; i < b.length; i++) buf[np + i] = b[i];
    return score(np + b.length);
  };
  switch (variantId) {
    case 'omaha':
      return {
        boardSize: 5,
        privateSize: 4,
        deck,
        hi: (p, b) => {
          let best = -1;
          for (let x = 0; x < p.length - 1; x++)
            for (let y = x + 1; y < p.length; y++)
              for (let i = 0; i < b.length - 2; i++)
                for (let j = i + 1; j < b.length - 1; j++)
                  for (let k = j + 1; k < b.length; k++) {
                    buf[0] = p[x]; buf[1] = p[y]; buf[2] = b[i]; buf[3] = b[j]; buf[4] = b[k];
                    const s = score(5);
                    if (s > best) best = s;
                  }
          return best;
        },
      };
    case 'stud':
      return { boardSize: 0, privateSize: 7, deck, hi: (p) => all(p, [], p.length) };
    case 'draw':
      return { boardSize: 0, privateSize: 5, deck, hi: (p) => all(p, [], 5) };
    default:
      return { boardSize: 5, privateSize: 2, deck, hi: (p, b) => all(p, b, 2) };
  }
}

export function scorerFor(variantId: string, wild?: WildRule | null): GameScorer {
  if (wild) return wildScorer(variantId, wild);
  switch (variantId) {
    case 'omaha':
      return { boardSize: 5, privateSize: 4, deck: FULL_DECK, hi: (p, b) => omahaFastScore(p, b) };
    case 'omaha-hilo':
      return { boardSize: 5, privateSize: 4, deck: FULL_DECK, hi: (p, b) => omahaFastScore(p, b), lo: (p, b) => omahaLowScore(p, b) };
    case 'short-deck':
      return {
        boardSize: 5,
        privateSize: 2,
        deck: SHORT_DECK,
        hi: (p, b) => {
          seven[0] = p[0];
          seven[1] = p[1];
          for (let i = 0; i < b.length; i++) seven[i + 2] = b[i];
          return shortDeckScore(seven, 2 + b.length);
        },
      };
    case 'stud':
      return { boardSize: 0, privateSize: 7, deck: FULL_DECK, hi: (p) => fastScore(p, p.length) };
    case 'draw':
      return { boardSize: 0, privateSize: 5, deck: FULL_DECK, hi: (p) => fastScore(p, 5) };
    case 'pineapple':
    case 'crazy-pineapple':
      return { boardSize: 5, privateSize: 2, deck: FULL_DECK, hi: pineappleHi };
    case 'big-o':
      return { boardSize: 5, privateSize: 5, deck: FULL_DECK, hi: bigOHi, lo: bigOLo };
    case 'razz':
      return { boardSize: 0, privateSize: 7, deck: FULL_DECK, hi: (p) => razzHi(p) };
    case 'deuce-seven':
      return { boardSize: 0, privateSize: 5, deck: FULL_DECK, hi: (p) => deuceSevenHi(p) };
    case 'badugi':
      return { boardSize: 0, privateSize: 4, deck: FULL_DECK, hi: (p) => badugiHi(p) };
    case 'pass-trash':
      return { boardSize: 0, privateSize: 7, deck: FULL_DECK, hi: (p) => fastScore(p, p.length) };
    default:
      return { boardSize: 5, privateSize: 2, deck: FULL_DECK, hi: holdemHi };
  }
}

// ---------------------------------------------------------------- starting hands

/** Seven Card Stud: first three cards. */
function studStart(c: number[]): number {
  const r = c.map((x) => (x >> 2) + 2).sort((a, b) => b - a);
  const suited = c.every((x) => (x & 3) === (c[0] & 3));
  if (r[0] === r[2]) return 0.99; // rolled-up trips
  const pair = r[0] === r[1] ? r[0] : r[1] === r[2] ? r[1] : 0;
  if (pair) return 0.72 + ((pair - 2) / 12) * 0.25;
  let s = ((r[0] - 2) / 12) * 0.35 + ((r[1] - 2) / 12) * 0.1;
  if (suited) s += 0.25;
  if (r[0] - r[2] <= 4) s += 0.15;
  return Math.min(0.7, s);
}

/** Five Card Draw: the five cards before the draw (also used to judge a final hand). */
function drawStart(c: number[]): number {
  const s = fastScore(c, 5);
  const cat = Math.floor(s / CAT);
  const top = Math.floor((s % CAT) / 15 ** 4);
  if (cat >= 4) return 0.97 + cat * 0.003; // straight or better
  if (cat === 3) return 0.92;
  if (cat === 2) return 0.82 + (top / 14) * 0.08;
  if (cat === 1) return 0.45 + ((top - 2) / 12) * 0.35;
  // High card: four to a flush or an open straight is a decent draw.
  let flush = 0;
  for (let su = 0; su < 4; su++) flush = Math.max(flush, c.filter((x) => (x & 3) === su).length);
  if (flush === 4) return 0.5;
  return ((top - 2) / 12) * 0.4;
}

/** Starting-hand percentile (0 worst, 1 best) for any game; each wild card makes a start much stronger. */
export function startPercentile(variantId: string, cards: number[], wild?: WildRule | null): number {
  const base = plainPercentile(variantId, cards.filter((c) => c !== JOKER_INT).length === cards.length ? cards : cards.map((c) => (c === JOKER_INT ? 48 : c)));
  if (!wild) return base;
  const flags = wildFlags(wild)!;
  const seen = isStudGame(getVariant(variantId)) ? cards.slice(0, 3) : cards;
  const w = seen.filter((c) => flags[c]).length;
  // Everyone's hands are stronger with wilds about, so a start without one is worth a bit less.
  return w ? 1 - (1 - base) * 0.3 ** w : base * 0.85;
}

function plainPercentile(variantId: string, cards: number[]): number {
  const more = moreStartPercentile(variantId, cards);
  if (more !== null) return more;
  switch (variantId) {
    case 'omaha':
      return omahaPercentile(cards);
    case 'omaha-hilo': {
      // Low cards (especially A-2) are worth much more when half the pot goes to the low.
      const lows = cards.filter((x) => lowVal(x) <= 8);
      const a2 = cards.some((x) => lowVal(x) === 1) && cards.some((x) => lowVal(x) === 2);
      return Math.min(1, omahaPercentile(cards) * 0.75 + (a2 ? 0.2 : 0) + lows.length * 0.03);
    }
    case 'stud':
      return studStart(cards.slice(0, 3));
    case 'draw':
      return drawStart(cards);
    default:
      return preflopPercentile(cards[0], cards[1]);
  }
}

// ---------------------------------------------------------------- draws, discards and passes

/**
 * Which cards (indexes) a player throws away in any draw game. `drawsLeft` counts
 * this draw too (3 on the first draw of a triple-draw game).
 */
export function drawDiscards(variantId: string, cards: number[], drawsLeft = 1, random: () => number = Math.random, wild?: WildRule | null): number[] {
  switch (variantId) {
    case 'deuce-seven':
      return deuceSevenDiscards(cards, drawsLeft);
    case 'badugi':
      return badugiDiscards(cards, drawsLeft);
    default:
      return chooseDiscards(cards, random, wild);
  }
}

/** Pineapple's throw-away and Pass the Trash's passes and throw-aways: exactly `n` cards. */
export function pickExactly(variantId: string, mode: 'discard' | 'pass', cards: number[], board: number[], n: number, random: () => number = Math.random): number[] {
  if (variantId === 'pineapple' || variantId === 'crazy-pineapple') return [pineappleDiscard(cards, board, random)].slice(0, n);
  return mode === 'pass' ? passPick(cards, n) : keepBest(cards, n);
}

// ---------------------------------------------------------------- five card draw

/** Which cards to throw away: keep made hands and good draws, otherwise keep the best high cards. */
export function chooseDiscards(cards: number[], random: () => number = Math.random, wild?: WildRule | null): number[] {
  if (wild) return wildDiscards(cards, wild);
  return plainDiscards(cards, random);
}

/** Wild-card Draw: never throw a wild away; keep what goes with it. */
function wildDiscards(cards: number[], wild: WildRule): number[] {
  const flags = wildFlags(wild)!;
  const cat = Math.floor(fastScoreWild(cards, 5, flags, wild.bug) / CAT);
  if (cat >= 4) return []; // straight or better: stand pat
  const isW = (c: number) => !!flags[c];
  const nat = cards.map((c, k) => ({ c, k, r: (c >> 2) + 2 })).filter((x) => !isW(x.c));
  const counts = new Map<number, number>();
  for (const x of nat) counts.set(x.r, (counts.get(x.r) ?? 0) + 1);
  let keep = nat.filter((x) => (counts.get(x.r) ?? 0) >= 2).map((x) => x.k);
  if (!keep.length && nat.length) {
    // No pair: keep the highest card to pair up with the wilds (or an ace for the bug).
    const top = nat.reduce((a, b) => (b.r > a.r ? b : a));
    keep = [top.k];
  }
  return cards.flatMap((c, k) => (isW(c) || keep.includes(k) ? [] : [k]));
}

function plainDiscards(cards: number[], random: () => number): number[] {
  const s = fastScore(cards, 5);
  const cat = Math.floor(s / CAT);
  const ranks = cards.map((x) => (x >> 2) + 2);
  const counts = new Map<number, number>();
  for (const r of ranks) counts.set(r, (counts.get(r) ?? 0) + 1);
  const idx = (pred: (r: number, k: number) => boolean) => ranks.flatMap((r, k) => (pred(r, k) ? [k] : []));

  if (cat >= 4 && cat !== 7) return []; // straight, flush, full house, straight flush: stand pat
  if (cat === 7 || cat === 3 || cat === 2 || cat === 1) {
    // Quads, trips, two pair, pair: keep the matched cards, draw to the rest.
    return idx((r) => (counts.get(r) ?? 0) < 2);
  }
  // Four to a flush: draw one.
  for (let su = 0; su < 4; su++) {
    const same = cards.flatMap((x, k) => ((x & 3) === su ? [k] : []));
    if (same.length === 4) return [0, 1, 2, 3, 4].filter((k) => !same.includes(k));
  }
  // Four to an open-ended straight: draw one.
  const sorted = [...new Set(ranks)].sort((a, b) => a - b);
  for (let i = 0; i + 3 < sorted.length; i++) {
    if (sorted[i + 3] - sorted[i] === 3 && sorted[i + 3] < 14) {
      const keep = sorted.slice(i, i + 4);
      return idx((r, k) => !keep.includes(r) || ranks.indexOf(r) !== k);
    }
  }
  // Nothing: keep an ace (or the top two high cards sometimes) and draw the rest.
  const order = ranks.map((r, k) => ({ r, k })).sort((a, b) => b.r - a.r);
  const keepN = order[0].r === 14 ? 1 : random() < 0.5 ? 2 : 1;
  const keep = order.slice(0, keepN).map((x) => x.k);
  return [0, 1, 2, 3, 4].filter((k) => !keep.includes(k));
}

// ---------------------------------------------------------------- equity for any game

export interface OpponentInfo {
  /** Cards of theirs we can see (Stud face-up cards). */
  known: number[];
  /** Their hidden cards right now. */
  hidden: number;
  /** Weakest starting hand they are assumed to hold (0 = anything). */
  floor: number;
  /** Draw games: how many draws they still get this hand (true = one). */
  drawsLeft?: boolean | number;
  /** Draw games: how many cards they took at each draw so far. Their hand is replayed through those draws,
   *  so a player who has drawn three times holds a hand that has had three chances to improve. */
  pastDraws?: number[];
  /** Pass the Trash: cards they have already thrown away (they kept the best of a bigger hand). */
  thrown?: number;
  /** Pass the Trash: the cards they passed at each pass so far. */
  passes?: number[];
  /** Hand reading, 0..1: how sure we are that their betting means a better-than-random hand right now. */
  connect?: number;
}

/** The best `size` cards of `cards`, always keeping the first `fixed` (cards a player has shown). */
function keepBestOf(cards: number[], fixed: number, size: number, score: (c: number[]) => number): number[] {
  const drop = cards.length - size;
  if (drop <= 0) return cards;
  let best: number[] = cards.slice(0, size);
  let bestScore = -Infinity;
  const free = cards.length - fixed;
  // Drop one or two of the hidden cards (all Pass the Trash needs).
  for (let a = 0; a < free; a++)
    for (let b = drop > 1 ? a + 1 : a; b < (drop > 1 ? free : a + 1); b++) {
      const hand = cards.filter((_, k) => k !== fixed + a && k !== fixed + b);
      const sc = score(hand);
      if (sc > bestScore) {
        bestScore = sc;
        best = hand;
      }
    }
  return best;
}

export interface GameEquityInput {
  variantId: string;
  mine: number[];
  board: number[];
  opponents: OpponentInfo[];
  /** Cards that are out of play but seen (e.g. folded Stud up cards). */
  dead: number[];
  iterations: number;
  random: () => number;
  /** Draw games: how many draws you still get this hand (true = one). */
  meDraws?: boolean | number;
  /** Cards each player holds at the end, when it isn't fixed (Pass the Trash: seven, then five). */
  privateSize?: number;
  /** Chance an opponent plays a weaker hand than their range (bluffs, loose calls). */
  looseChance?: number;
  /** Wild cards in play. */
  wild?: WildRule | null;
}

/**
 * Chance to win for any game (ties and split pots count as a share). In
 * Hi-Lo games the high and low halves are scored separately. Opponents'
 * hidden cards and all future cards are simulated, never peeked at.
 */
export function estimateGameEquity({ variantId, mine, board, opponents, dead, iterations, random, meDraws = false, looseChance = 0, wild = null, privateSize }: GameEquityInput): number {
  if (!opponents.length) return 1;
  const base = scorerFor(variantId, wild);
  const g = privateSize ? { ...base, privateSize } : base;
  const variant = getVariant(variantId);
  const known = new Set([...mine, ...board, ...dead, ...opponents.flatMap((o) => o.known)]);
  const deck = g.deck.filter((c) => !known.has(c));
  const used = new Uint8Array(53);
  // Draw games: thrown-away cards are shuffled back in if the deck runs low, as at a real table.
  const discarded: number[] = [];
  const draw = (): number => {
    for (let pass = 0; pass < 2; pass++) {
      for (let guard = 0; guard < 1000; guard++) {
        const c = deck[Math.floor(random() * deck.length)];
        if (!used[c]) {
          used[c] = 1;
          return c;
        }
      }
      for (const d of discarded) used[d] = 0;
      discarded.length = 0;
    }
    throw new Error('ran out of cards');
  };
  /** Cards still free to deal (a big table of seven-card hands leaves few, so the extra guessing is skipped). */
  const spare = () => {
    let n = 0;
    for (const c of deck) if (!used[c]) n++;
    return n;
  };
  const swap = (cards: number[], draws: number) => {
    for (let left = draws; left > 0; left--)
      for (const k of drawDiscards(variantId, cards, left, random, wild)) {
        discarded.push(cards[k]);
        cards[k] = draw();
      }
  };
  const isDraw = isDrawGame(variant);
  const myDraws = Number(meDraws);
  const myFuture = isDraw ? 0 : g.privateSize - mine.length;
  const boardNeed = g.boardSize - board.length;
  let total = 0;
  for (let it = 0; it < iterations; it++) {
    used.fill(0);
    discarded.length = 0;
    // Opponents' hidden cards, re-dealt a few times to respect their likely range.
    const opp: number[][] = [];
    // One guess at an opponent's hand as it is now: their likely starting range, their draws so far replayed.
    let reserve = 0;
    const guess = (o: OpponentInfo, floor: number): number[] => {
      let cards: number[] = [];
      const hiddenNow = isDraw ? g.privateSize - o.known.length : o.hidden;
      // Draw games: re-deal until a sensible player with that hand would have drawn just what they did
      // (someone who stood pat almost always has a made hand).
      for (let attempt = 0; attempt < 12; attempt++) {
        const thrownAway: number[] = [];
        let fits = true;
        for (let tries = 0; tries < 20; tries++) {
          cards = [...o.known];
          for (let k = 0; k < hiddenNow; k++) cards.push(draw());
          const startCards = isStudGame(variant) ? cards.slice(0, 3) : cards;
          if (floor <= 0 || tries === 19 || startPercentile(variantId, startCards, wild) >= floor) break;
          for (let k = o.known.length; k < cards.length; k++) used[cards[k]] = 0;
        }
        // Their draws so far, replayed: they threw the cards a sensible player would, as many as they took.
        if (isDraw && o.pastDraws?.length) {
          const total = o.pastDraws.length + Number(o.drawsLeft ?? 0);
          o.pastDraws.forEach((count, j) => {
            const natural = drawDiscards(variantId, cards, total - j, random, wild);
            if (j === o.pastDraws!.length - 1 ? natural.length !== count : Math.abs(natural.length - count) > 1) fits = false;
            const out = natural.slice(0, count);
            while (out.length < count) {
              const k = Math.floor(random() * cards.length);
              if (!out.includes(k)) out.push(k);
            }
            for (const k of out) {
              thrownAway.push(cards[k]);
              cards[k] = draw();
            }
          });
        }
        if (fits || attempt === 11) {
          discarded.push(...thrownAway);
          break;
        }
        for (const c of [...thrownAway, ...cards.slice(o.known.length)]) used[c] = 0;
      }
      // Pass the Trash, before anything is shown: at each pass they gave away their worst cards and got
      // someone else's (random to us), so their hand has been improved a little each time.
      if (o.passes?.length && !o.known.length && !isDraw && spare() - reserve > 3) {
        for (const n of o.passes) {
          const out = pickExactly(variantId, 'pass', cards, board, n, random);
          for (const k of out) {
            const gone = cards[k];
            cards[k] = draw();
            used[gone] = 0; // passed on to someone else: back in the pool of unknown cards
          }
        }
      }
      // Pass the Trash: they kept the best five of seven, so deal the thrown cards too and drop the worst
      // (never a card they have shown).
      if (o.thrown && !isDraw && spare() - reserve > o.thrown + 1) {
        for (let k = 0; k < o.thrown; k++) cards.push(draw());
        const all = cards;
        cards = keepBestOf(all, o.known.length, all.length - o.thrown, (c) => g.hi(c, board));
        for (const c of all) if (!cards.includes(c)) used[c] = 0;
      }
      return cards;
    };
    for (let oi = 0; oi < opponents.length; oi++) {
      const o = opponents[oi];
      // Cards the rest of this deal still needs (later opponents, the board, your own), so extra guessing never runs the deck dry.
      reserve = boardNeed + myFuture + opponents.slice(oi + 1).reduce((a, x) => a + (isDraw ? g.privateSize - x.known.length : x.hidden), 0);
      const floor = looseChance > 0 && random() < looseChance ? 0 : o.floor;
      let cards = guess(o, floor);
      // Hand reading: a player who keeps betting or calling usually has something, so (with chance `connect`)
      // take the best of three guesses (five in triple-draw lowball, where a bet after the last draw almost always means a made hand), judged by the hand they hold right now.
      const nowSize = cards.length + board.length;
      if (o.connect && nowSize >= Math.min(5, g.privateSize + g.boardSize) && random() < o.connect) {
        let best = g.hi(cards, board);
        for (let alt = 0; alt < (variant.lowball && isDraw ? 4 : 2); alt++) {
          if (spare() - reserve < 2 * g.privateSize + 2) break;
          const other = guess(o, floor);
          const sc = g.hi(other, board);
          const loser = sc > best ? cards : other;
          for (let k = o.known.length; k < loser.length; k++) used[loser[k]] = 0;
          if (sc > best) {
            best = sc;
            cards = other;
          }
        }
      }
      // Still to draw: they swap cards the way a sensible player would.
      if (isDraw && o.drawsLeft) swap(cards, Number(o.drawsLeft));
      opp.push(cards);
    }
    const fullBoard = board.slice();
    for (let k = 0; k < boardNeed; k++) fullBoard.push(draw());
    const me = mine.slice();
    for (let k = 0; k < myFuture; k++) me.push(draw());
    if (isDraw && myDraws) swap(me, myDraws);
    for (const o of opp) while (!isDraw && o.length < g.privateSize) o.push(draw());

    const myHi = g.hi(me, fullBoard);
    let bestHi = myHi;
    for (const o of opp) bestHi = Math.max(bestHi, g.hi(o, fullBoard));
    const hiShare = myHi === bestHi ? 1 / (1 + opp.filter((o) => g.hi(o, fullBoard) === bestHi).length) : 0;
    if (g.lo) {
      const myLo = g.lo(me, fullBoard);
      let bestLo = myLo;
      for (const o of opp) bestLo = Math.min(bestLo, g.lo(o, fullBoard));
      if (bestLo === Infinity) total += hiShare;
      else {
        const loShare = myLo === bestLo ? 1 / (1 + opp.filter((o) => g.lo!(o, fullBoard) === bestLo).length) : 0;
        total += hiShare / 2 + loShare / 2;
      }
    } else total += hiShare;
  }
  return total / iterations;
}
