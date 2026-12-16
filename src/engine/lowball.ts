/**
 * Lowball hand ranking: games where the LOWEST hand wins (Razz, 2-7 Triple
 * Draw, Badugi). Each evaluator returns an EvaluatedHand whose `score` is
 * still "higher is better", so the showdown code works unchanged.
 *
 * The *Raw functions give the plain lowball value (lower is better) and work
 * on small arrays of numbers, so the bots' fast simulations share them.
 * Values: ace = 1 in Razz and Badugi; in 2-7 the ace is always high (14).
 */
import { Card, rankName } from './cards';
import { EvaluatedHand, evaluate5, HandCategory } from './evaluator';

const B = 15;
const B5 = B ** 5;
/** Larger than any raw lowball value: score = LOW_TOP - raw. */
export const LOW_TOP = 12 * B5;

export const lowValue = (rank: number) => (rank === 14 ? 1 : rank);
const valueChar = (v: number) => (v === 1 || v === 14 ? 'A' : v === 13 ? 'K' : v === 12 ? 'Q' : v === 11 ? 'J' : v === 10 ? 'T' : String(v));
export const valueName = (v: number, plural = false) => rankName(v === 1 ? 14 : v, plural);

// ---------------------------------------------------------------- Razz (ace-to-five)

/** Pairing patterns, best first: no pair, pair, two pair, trips, full house, quads. */
function patternCat(counts: number[]): number {
  const [a, b] = counts;
  if (a === 1) return 0;
  if (a === 2) return b === 2 ? 2 : 1;
  if (a === 3) return b === 2 ? 4 : 3;
  return 5;
}

/**
 * Best ace-to-five low from any number of card values (1..13), using up to five
 * of them. Straights and flushes don't count. Lower is better. With fewer than
 * five values (Stud's early streets) it scores just those, for "who shows best".
 */
export function a5Raw(values: ArrayLike<number>): number {
  const cnt = new Array<number>(14).fill(0);
  for (let i = 0; i < values.length; i++) cnt[values[i]]++;
  // Every rank once (lowest first), then the lowest pairs, then trips...: fewest pairs is always best.
  const used = new Array<number>(14).fill(0);
  let n = 0;
  const want = Math.min(5, values.length);
  for (let level = 1; level <= 4 && n < want; level++)
    for (let v = 1; v <= 13 && n < want; v++)
      if (cnt[v] >= level) {
        used[v]++;
        n++;
      }
  const groups: [number, number][] = [];
  for (let v = 13; v >= 1; v--) if (used[v]) groups.push([used[v], v]);
  groups.sort((x, y) => y[0] - x[0] || y[1] - x[1]);
  let raw = patternCat(groups.map((g) => g[0]));
  let k = 0;
  for (const [c, v] of groups) for (let j = 0; j < c; j++, k++) raw = raw * B + v;
  for (; k < 5; k++) raw *= B;
  return raw;
}

const A5_NAMES = ['', 'Pair', 'Two pair', 'Three of a kind', 'Full house', 'Four of a kind'];
const A5_CATS = [HandCategory.HighCard, HandCategory.OnePair, HandCategory.TwoPair, HandCategory.ThreeOfAKind, HandCategory.FullHouse, HandCategory.FourOfAKind];

/** Digits of a raw value: [category, v1..v5]. */
function digits(raw: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < 5; i++) {
    out.unshift(raw % B);
    raw = Math.floor(raw / B);
  }
  return [raw, ...out];
}

/** "Seven-five low" style name from values high to low. */
function lowName(vals: number[]): string {
  if (vals[0] === 5 && vals[4] === 1) return 'the wheel';
  return `${valueName(vals[0])}-${valueName(vals[1]).toLowerCase()} low`;
}

/** Razz: the best ace-to-five low from five or more cards. */
export function evaluateRazz(cards: Card[]): EvaluatedHand {
  const raw = a5Raw(cards.map((c) => lowValue(c.rank)));
  const [cat, ...vals] = digits(raw);
  // Pick the cards: each value as many times as it is used.
  const pool = cards.slice();
  const used: Card[] = [];
  for (const v of vals) {
    const k = pool.findIndex((c) => lowValue(c.rank) === v);
    if (k >= 0) used.push(...pool.splice(k, 1));
  }
  const label = vals.map(valueChar).join('-');
  const description = cat === 0 ? `${label} (${lowName(vals)})` : `${A5_NAMES[cat]}, ${label}`;
  return { category: A5_CATS[cat], tiebreak: vals, score: LOW_TOP - raw, cards: used, description };
}

/** Razz: what the face-up cards show; the best (lowest) showing acts first, so higher = better here. */
export function razzShowing(up: Card[]): number {
  return LOW_TOP - a5Raw(up.map((c) => lowValue(c.rank)));
}

// ---------------------------------------------------------------- 2-7 (deuce-to-seven)

/** 2-7 lowball value of exactly five cards from a regular high-hand score: aces are always high, so A-2-3-4-5 is no straight. */
export function deuceSevenRawFromHigh(category: number, tiebreak: number[], wheel: boolean, flush: boolean): number {
  if (wheel) return (flush ? HandCategory.Flush : HandCategory.HighCard) * B5 + ((((14 * B + 5) * B + 4) * B + 3) * B + 2);
  let raw = category;
  for (let i = 0; i < 5; i++) raw = raw * B + (tiebreak[i] ?? 0);
  return raw;
}

/** 2-7 Triple Draw: straights and flushes count against you, aces are high, best is 7-5-4-3-2. */
export function evaluateDeuceSeven(cards: Card[]): EvaluatedHand {
  const e = evaluate5(cards);
  const wheel = (e.category === HandCategory.Straight || e.category === HandCategory.StraightFlush) && e.tiebreak[0] === 5;
  const flush = cards.every((c) => c.suit === cards[0].suit);
  const raw = deuceSevenRawFromHigh(e.category, e.tiebreak, wheel, flush);
  const sorted = cards.slice().sort((a, b) => b.rank - a.rank);
  const vals = sorted.map((c) => c.rank);
  const category = wheel ? (flush ? HandCategory.Flush : HandCategory.HighCard) : e.category;
  const label = vals.map(valueChar).join('-');
  const description =
    category === HandCategory.HighCard
      ? `${label} (${valueName(vals[0])}-${valueName(vals[1]).toLowerCase()} low)`
      : `${wheel ? (flush ? 'Flush' : 'Ace high') : e.description} (${label})`;
  return { category, tiebreak: wheel ? [14, 5, 4, 3, 2] : category === HandCategory.HighCard ? vals : e.tiebreak, score: LOW_TOP - raw, cards: wheel || category === HandCategory.HighCard ? sorted : e.cards, description };
}

// ---------------------------------------------------------------- Badugi

/**
 * Badugi: the biggest set of cards with no two of the same suit or rank (ace low).
 * More cards always beats fewer; then the lower highest card wins. Lower is better.
 * `values` 1..13, `suits` 0..3, same length. Returns [raw, bitmask of the cards used].
 */
export function badugiRaw(values: ArrayLike<number>, suits: ArrayLike<number>): [number, number] {
  const n = values.length;
  let best = Infinity;
  let bestMask = 0;
  for (let m = 1; m < 1 << n; m++) {
    let sm = 0;
    let rm = 0;
    let size = 0;
    let ok = true;
    for (let i = 0; i < n && ok; i++) {
      if (!(m & (1 << i))) continue;
      const sb = 1 << suits[i];
      const rb = 1 << values[i];
      if (sm & sb || rm & rb) ok = false;
      sm |= sb;
      rm |= rb;
      size++;
    }
    if (!ok) continue;
    let raw = 4 - size;
    let k = 0;
    for (let v = 13; v >= 1; v--)
      if (rm & (1 << v)) {
        raw = raw * B + v;
        k++;
      }
    for (; k < 4; k++) raw *= B;
    if (raw < best) {
      best = raw;
      bestMask = m;
    }
  }
  return [best, bestMask];
}

const SUIT_INDEX: Record<string, number> = { c: 0, d: 1, h: 2, s: 3 };
const SIZE_WORD = ['', 'One-card', 'Two-card', 'Three-card'];

export function evaluateBadugi(cards: Card[]): EvaluatedHand {
  const [raw, mask] = badugiRaw(cards.map((c) => lowValue(c.rank)), cards.map((c) => SUIT_INDEX[c.suit]));
  const used = cards.filter((_, i) => mask & (1 << i)).sort((a, b) => lowValue(b.rank) - lowValue(a.rank));
  const vals = used.map((c) => lowValue(c.rank));
  const label = vals.map(valueChar).join('-');
  const description = used.length === 4 ? `Badugi, ${label}` : `${SIZE_WORD[used.length]} ${label}`;
  return { category: HandCategory.HighCard, tiebreak: vals, score: LOW_TOP - raw, cards: used, description };
}

// ---------------------------------------------------------------- explaining a lowball win

const CAT_WORD: Record<number, string> = {
  [HandCategory.HighCard]: 'no pair',
  [HandCategory.OnePair]: 'a pair',
  [HandCategory.TwoPair]: 'two pair',
  [HandCategory.ThreeOfAKind]: 'three of a kind',
  [HandCategory.Straight]: 'a straight',
  [HandCategory.Flush]: 'a flush',
  [HandCategory.FullHouse]: 'a full house',
  [HandCategory.FourOfAKind]: 'four of a kind',
  [HandCategory.StraightFlush]: 'a straight flush',
};

/** Why `win` beats `lose` in a lowball game, in plain words. */
export function explainLowball(win: EvaluatedHand, lose: EvaluatedHand, game: 'razz' | '27' | 'badugi'): string {
  if (game === 'badugi' && win.cards.length !== lose.cards.length) return `a ${win.cards.length}-card hand beats a ${lose.cards.length}-card hand`;
  if (game !== 'badugi' && win.category !== lose.category) {
    if (game === '27') return `in 2-7 ${CAT_WORD[lose.category]} is worse than ${CAT_WORD[win.category]}`;
    if (win.category === HandCategory.HighCard) return 'no pair beats any pair';
    return 'fewer paired cards is better';
  }
  if (game !== 'badugi' && win.category !== HandCategory.HighCard) {
    return win.tiebreak[0] !== lose.tiebreak[0] ? `both are ${CAT_WORD[win.category]}, and the lower one wins` : 'both are the same kind of hand, and the lower cards win';
  }
  const i = win.tiebreak.findIndex((v, k) => v !== lose.tiebreak[k]);
  if (i < 0) return 'lower cards win';
  const which = i === 0 ? 'highest cards' : `${['', 'second', 'third', 'fourth', 'fifth'][i]} cards`;
  return `lower is better, and on the ${which} ${valueName(win.tiebreak[i])} beats ${valueName(lose.tiebreak[i])}`;
}
