/**
 * Preflop hand strength as a percentile (0 = worst, 1 = best) using the
 * Chen formula to rank the 169 starting hand types.
 */
const percentileTable = new Float32Array(52 * 52);
let built = false;

function chen(r1: number, r2: number, suited: boolean): number {
  const hi = Math.max(r1, r2);
  const lo = Math.min(r1, r2);
  const pts = (r: number) => (r === 14 ? 10 : r === 13 ? 8 : r === 12 ? 7 : r === 11 ? 6 : r / 2);
  let s = pts(hi);
  // Pairs: Chen gives 5+; nudge small pairs up, they are stronger than their score suggests.
  if (hi === lo) return Math.max(5, s * 2) + 2;
  if (suited) s += 2;
  const gap = hi - lo - 1;
  s -= gap === 0 ? 0 : gap === 1 ? 1 : gap === 2 ? 2 : gap === 3 ? 4 : 5;
  if (gap <= 1 && hi < 12) s += 1;
  return Math.ceil(s);
}

function build() {
  const scores: number[] = [];
  const all: [number, number, number][] = [];
  for (let a = 0; a < 52; a++)
    for (let b = a + 1; b < 52; b++) {
      const sc = chen((a >> 2) + 2, (b >> 2) + 2, (a & 3) === (b & 3));
      // Tiny tie-break by high cards so equal Chen scores are ordered sensibly.
      const tb = sc + (Math.max(a, b) >> 2) / 100 + (Math.min(a, b) >> 2) / 10000;
      scores.push(tb);
      all.push([a, b, tb]);
    }
  scores.sort((x, y) => x - y);
  for (const [a, b, tb] of all) {
    // fraction of combos strictly weaker
    let lo = 0, hi = scores.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (scores[mid] < tb) lo = mid + 1;
      else hi = mid;
    }
    const p = lo / scores.length;
    percentileTable[a * 52 + b] = p;
    percentileTable[b * 52 + a] = p;
  }
  built = true;
}

export function preflopPercentile(c1: number, c2: number): number {
  if (!built) build();
  return percentileTable[c1 * 52 + c2];
}

/**
 * Omaha starting-hand strength (4 cards) as a percentile. Omaha hands are
 * about how well the cards work TOGETHER: several good two-card combos,
 * suits (double-suited is best) and connected ranks. Duplicate ranks beyond
 * a pair are bad because you can only use two hole cards.
 */
function omahaRaw(cards: number[]): number {
  const ps: number[] = [];
  for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) ps.push(preflopPercentile(cards[i], cards[j]));
  ps.sort((x, y) => y - x);
  let s = 0.4 * ps[0] + 0.3 * ps[1] + 0.18 * ps[2] + 0.12 * ps[3];
  const rankCount = new Map<number, number>();
  const suitCount = [0, 0, 0, 0];
  for (const c of cards) {
    rankCount.set(c >> 2, (rankCount.get(c >> 2) ?? 0) + 1);
    suitCount[c & 3]++;
  }
  for (const n of rankCount.values()) if (n >= 3) s -= 0.12 * (n - 2);
  const suitedPairs = suitCount.filter((n) => n >= 2).length;
  if (suitedPairs === 2) s += 0.06; // double-suited
  if (suitCount.some((n) => n >= 3)) s -= 0.03; // three of a suit wastes a card
  const ranks = [...rankCount.keys()].sort((a, b) => a - b);
  if (ranks.length === 4 && ranks[3] - ranks[0] <= 4) s += 0.04; // four connected cards
  return s;
}

let omahaTable: Float64Array | null = null;
function buildOmaha() {
  // Calibrate against a fixed sample of random hands (deterministic, so bots behave the same every run).
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const N = 12000;
  const t = new Float64Array(N);
  for (let n = 0; n < N; n++) {
    const hand: number[] = [];
    while (hand.length < 4) {
      const c = Math.floor(rnd() * 52);
      if (!hand.includes(c)) hand.push(c);
    }
    t[n] = omahaRaw(hand);
  }
  omahaTable = t.sort();
}

export function omahaPercentile(cards: number[]): number {
  if (!omahaTable) buildOmaha();
  const t = omahaTable!;
  const v = omahaRaw(cards);
  let lo = 0, hi = t.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (t[mid] < v) lo = mid + 1;
    else hi = mid;
  }
  return lo / t.length;
}

/** Starting-hand percentile for any variant (2 or 4 hole cards). */
export function startingPercentile(cards: number[]): number {
  return cards.length === 4 ? omahaPercentile(cards) : preflopPercentile(cards[0], cards[1]);
}
