/**
 * Bot knowledge for the newer games, on integer cards (0..51: rank = (c >> 2) + 2,
 * suit = c & 3): Pineapple and Crazy Pineapple, Big O, Razz, 2-7 Triple Draw,
 * Badugi and Pass the Trash. games.ts plugs these into the shared simulator.
 */
import { a5Raw, badugiRaw, deuceSevenRawFromHigh, fastScore, LOW_TOP, omahaFastScore } from '../engine';
import { omahaLowScore } from './lowScores';
import { preflopPercentile } from './preflop';

const CAT = 15 ** 5;
const rankOf = (c: number) => (c >> 2) + 2;
const suitOf = (c: number) => c & 3;
/** Ace low. */
const lowVal = (c: number) => (rankOf(c) === 14 ? 1 : rankOf(c));

// ---------------------------------------------------------------- hand scores (higher = better)

const vals = new Int32Array(7);
/** Razz: best ace-to-five low of the cards, as "higher is better". */
export function razzHi(p: ArrayLike<number>): number {
  const n = p.length;
  for (let i = 0; i < n; i++) vals[i] = lowVal(p[i]);
  return LOW_TOP - a5Raw(vals.subarray(0, n));
}

const WHEEL = (1 << 14) | (1 << 2) | (1 << 3) | (1 << 4) | (1 << 5);
/** 2-7 lowball value of five cards (lower is better). */
export function raw27(p: ArrayLike<number>): number {
  const s = fastScore(p, 5);
  const cat = Math.floor(s / CAT);
  if (cat === 4 || cat === 8) {
    let mask = 0;
    for (let i = 0; i < 5; i++) mask |= 1 << rankOf(p[i]);
    if (mask === WHEEL) return deuceSevenRawFromHigh(cat, [], true, cat === 8);
  }
  return s;
}
export const deuceSevenHi = (p: ArrayLike<number>) => LOW_TOP - raw27(p);

const bv = new Int32Array(4);
const bs = new Int32Array(4);
/** Badugi value of up to four cards (lower is better) and the cards used (bitmask). */
export function badugiOf(p: ArrayLike<number>): [number, number] {
  const n = Math.min(4, p.length);
  for (let i = 0; i < n; i++) {
    bv[i] = lowVal(p[i]);
    bs[i] = suitOf(p[i]);
  }
  return badugiRaw(bv.subarray(0, n), bs.subarray(0, n));
}
export const badugiHi = (p: ArrayLike<number>) => LOW_TOP - badugiOf(p)[0];

const seven = new Int32Array(7);
function holdem2(a: number, b: number, board: ArrayLike<number>): number {
  seven[0] = a;
  seven[1] = b;
  for (let i = 0; i < board.length; i++) seven[i + 2] = board[i];
  return fastScore(seven, 2 + board.length);
}
/** Pineapple games: before the discard, a hand is worth the best two of its three cards. */
export function pineappleHi(p: ArrayLike<number>, board: ArrayLike<number>): number {
  if (p.length < 3) return holdem2(p[0], p[1], board);
  return Math.max(holdem2(p[0], p[1], board), holdem2(p[0], p[2], board), holdem2(p[1], p[2], board));
}

export const bigOHi = (p: ArrayLike<number>, b: ArrayLike<number>) => omahaFastScore(p, b);
export const bigOLo = (p: ArrayLike<number>, b: ArrayLike<number>) => omahaLowScore(p, b);

// ---------------------------------------------------------------- starting hands

/** Turns a raw "how good" number into a percentile against random hands of the same size (deterministic). */
function calibrated(size: number, raw: (cards: number[]) => number, samples = 6000): (cards: number[]) => number {
  let table: Float64Array | null = null;
  return (cards) => {
    if (!table) {
      let seed = 4242 + size;
      const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
      table = new Float64Array(samples);
      for (let n = 0; n < samples; n++) {
        const hand: number[] = [];
        while (hand.length < size) {
          const c = Math.floor(rnd() * 52);
          if (!hand.includes(c)) hand.push(c);
        }
        table[n] = raw(hand);
      }
      table.sort();
    }
    const v = raw(cards);
    let lo = 0;
    let hi = table.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (table[mid] < v) lo = mid + 1;
      else hi = mid;
    }
    return lo / table.length;
  };
}

const pairPcts = (c: number[]) => {
  const ps: number[] = [];
  for (let i = 0; i < c.length; i++) for (let j = i + 1; j < c.length; j++) ps.push(preflopPercentile(c[i], c[j]));
  return ps.sort((x, y) => y - x);
};

const pineappleStart = calibrated(3, (c) => {
  const ps = pairPcts(c);
  return 0.7 * ps[0] + 0.2 * ps[1] + 0.1 * ps[2];
});
const crazyStart = calibrated(3, (c) => {
  const ps = pairPcts(c);
  return 0.55 * ps[0] + 0.3 * ps[1] + 0.15 * ps[2];
});

const bigOStart = calibrated(5, (c) => {
  const ps = pairPcts(c);
  let s = 0.35 * ps[0] + 0.25 * ps[1] + 0.15 * ps[2] + 0.1 * ps[3];
  const lows = new Set(c.map(lowVal).filter((v) => v <= 8));
  const has = (v: number) => lows.has(v);
  if (has(1) && has(2)) s += 0.25;
  else if (has(1) && has(3)) s += 0.12;
  s += lows.size * 0.03;
  const ranks = new Map<number, number>();
  for (const x of c) ranks.set(rankOf(x), (ranks.get(rankOf(x)) ?? 0) + 1);
  for (const n of ranks.values()) if (n >= 3) s -= 0.12 * (n - 2);
  return s;
});

/** Razz: three cards, lower and unpaired is better. Also judges later streets on all cards so far. */
const razzStart = calibrated(3, (c) => -a5Raw(c.slice(0, 3).map(lowVal)));

/** 2-7: how close the five cards are to a good low (what you keep after a sensible draw, and how low). */
function deuceSevenRaw(c: number[]): number {
  const toss = deuceSevenDiscards(c, 3);
  const keep = c.filter((_, k) => !toss.includes(k)).map(rankOf).sort((a, b) => b - a);
  if (!keep.length) return 0;
  return keep.length * 10 - keep[0] - (keep[1] ?? 0) * 0.2 + (toss.length === 0 ? 6 : 0);
}
const deuceSevenStart = calibrated(5, deuceSevenRaw);

/** Badugi: how many cards make a badugi, and how low they are. */
function badugiStartRaw(c: number[]): number {
  const [raw, mask] = badugiOf(c);
  void raw;
  const used = c.filter((_, i) => mask & (1 << i)).map(lowVal).sort((a, b) => b - a);
  return used.length * 20 - used[0] * 1.2 - (used[1] ?? 0) * 0.3;
}
const badugiStart = calibrated(4, badugiStartRaw);

/** Pass the Trash: the best five of the seven (the passing will change things, but a strong seven is still strong). */
const passStart = calibrated(7, (c) => fastScore(c, c.length) + potential(c) * 1e3);

/** Starting-hand percentile for the newer games, or null if `variantId` isn't one of them. */
export function moreStartPercentile(variantId: string, cards: number[]): number | null {
  switch (variantId) {
    case 'pineapple':
      return cards.length >= 3 ? pineappleStart(cards) : preflopPercentile(cards[0], cards[1]);
    case 'crazy-pineapple':
      return cards.length >= 3 ? crazyStart(cards) : preflopPercentile(cards[0], cards[1]);
    case 'big-o':
      return bigOStart(cards);
    case 'razz':
      return razzStart(cards);
    case 'deuce-seven':
      return deuceSevenStart(cards);
    case 'badugi':
      return badugiStart(cards);
    case 'pass-trash':
      return cards.length === 7 ? passStart(cards) : Math.min(1, Math.max(0, (Math.floor(fastScore(cards, cards.length) / CAT) + 1) / 9));
    default:
      return null;
  }
}

// ---------------------------------------------------------------- draws (lowball)

/** 2-7: cards to throw away. `drawsLeft` counts this draw too. */
export function deuceSevenDiscards(cards: number[], drawsLeft: number): number[] {
  const r = cards.map(rankOf);
  const raw = raw27(cards);
  const cat = Math.floor(raw / CAT);
  const top = Math.max(...r);
  // A made low that's good enough for this stage: stand pat.
  const patTop = drawsLeft >= 3 ? 8 : drawsLeft === 2 ? 9 : 10;
  if (cat === 0 && top <= patTop) return [];
  // Keep one of each rank 8 or lower (never an ace: it's high here), at most four, lowest first.
  const keepMax = drawsLeft === 1 ? 9 : 8;
  const keep: number[] = [];
  const seen = new Set<number>();
  r.map((x, k) => ({ x, k }))
    .sort((a, b) => a.x - b.x)
    .forEach(({ x, k }) => {
      if (x <= keepMax && !seen.has(x) && keep.length < 4) {
        seen.add(x);
        keep.push(k);
      }
    });
  return cards.map((_, k) => k).filter((k) => !keep.includes(k));
}

/** Badugi: cards to throw away. */
export function badugiDiscards(cards: number[], drawsLeft: number): number[] {
  const [, mask] = badugiOf(cards);
  const used = cards.map((_, k) => k).filter((k) => mask & (1 << k));
  const v = (k: number) => lowVal(cards[k]);
  const top = Math.max(...used.map(v));
  if (used.length === 4) {
    // A badugi: keep it, unless it's rough and there are draws to improve it.
    if (top <= 10 || drawsLeft <= 1) return [];
    return [used.reduce((a, b) => (v(b) > v(a) ? b : a))];
  }
  // Keep the low cards of the best partial hand; throw high ones while there's time.
  let keep = used.filter((k) => drawsLeft === 1 || v(k) <= 8);
  if (!keep.length) keep = [used.reduce((a, b) => (v(b) < v(a) ? b : a))];
  return cards.map((_, k) => k).filter((k) => !keep.includes(k));
}

// ---------------------------------------------------------------- discards and passes (Pineapple, Pass the Trash)

/** A rough "how promising" score for a handful of cards: pairs and trips, suits, connected ranks, high cards. */
export function potential(cards: number[]): number {
  const counts = new Map<number, number>();
  const suits = [0, 0, 0, 0];
  for (const c of cards) {
    counts.set(rankOf(c), (counts.get(rankOf(c)) ?? 0) + 1);
    suits[suitOf(c)]++;
  }
  let s = 0;
  for (const [r, n] of counts) s += [0, 0, 6, 15, 30][n] * (1 + r / 28);
  s += [0, 0, 1, 3, 8, 20, 20, 20][Math.max(...suits)];
  let mask = 0;
  for (const r of counts.keys()) mask |= 1 << r | (r === 14 ? 2 : 0);
  let run = 0;
  for (let lo = 1; lo <= 10; lo++) {
    let k = 0;
    for (let r = lo; r < lo + 5; r++) if (mask & (1 << r)) k++;
    run = Math.max(run, k);
  }
  s += [0, 0, 0, 2, 6, 18][run];
  for (const c of cards) s += rankOf(c) / 50;
  return s;
}

function combos(n: number, k: number): number[][] {
  const out: number[][] = [];
  const pick = (start: number, acc: number[]) => {
    if (acc.length === k) return void out.push(acc.slice());
    for (let i = start; i < n; i++) pick(i + 1, [...acc, i]);
  };
  pick(0, []);
  return out;
}

/** Pineapple and Crazy Pineapple: which card to throw away (index into `cards`). */
export function pineappleDiscard(cards: number[], board: number[], random: () => number): number {
  if (board.length < 3) {
    // Before the flop: keep the best starting pair.
    let best = 0;
    let bestV = -1;
    for (let k = 0; k < 3; k++) {
      const [a, b] = cards.filter((_, j) => j !== k);
      const v = preflopPercentile(a, b);
      if (v > bestV) [best, bestV] = [k, v];
    }
    return best;
  }
  // After the flop: which two cards do best against a random hand over the rest of the board.
  const used = new Set([...cards, ...board]);
  const deck = Array.from({ length: 52 }, (_, i) => i).filter((c) => !used.has(c));
  const draw = (taken: Set<number>) => {
    for (;;) {
      const c = deck[Math.floor(random() * deck.length)];
      if (!taken.has(c)) {
        taken.add(c);
        return c;
      }
    }
  };
  const wins = [0, 0, 0];
  for (let it = 0; it < 120; it++) {
    const taken = new Set<number>();
    const full = board.slice();
    while (full.length < 5) full.push(draw(taken));
    const opp = [draw(taken), draw(taken)];
    const theirs = holdem2(opp[0], opp[1], full);
    for (let k = 0; k < 3; k++) {
      const [a, b] = cards.filter((_, j) => j !== k);
      const mine = holdem2(a, b, full);
      wins[k] += mine > theirs ? 1 : mine === theirs ? 0.5 : 0;
    }
  }
  return wins.indexOf(Math.max(...wins));
}

/** Pass the Trash: which `n` cards to pass (keep the most promising rest). */
export function passPick(cards: number[], n: number): number[] {
  let best: number[] = [];
  let bestV = -Infinity;
  for (const out of combos(cards.length, n)) {
    const v = potential(cards.filter((_, k) => !out.includes(k)));
    if (v > bestV) [best, bestV] = [out, v];
  }
  return best;
}

/** Throw away `n` cards keeping the best poker hand (Pass the Trash: seven down to five). */
export function keepBest(cards: number[], n: number): number[] {
  let best: number[] = [];
  let bestV = -Infinity;
  for (const out of combos(cards.length, n)) {
    const rest = cards.filter((_, k) => !out.includes(k));
    const v = rest.length >= 5 ? fastScore(rest, rest.length) : potential(rest);
    if (v > bestV) [best, bestV] = [out, v];
  }
  return best;
}
