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
