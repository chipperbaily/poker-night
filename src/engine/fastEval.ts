/**
 * Allocation-free 7-card evaluator used by bots for fast simulations.
 * Cards are integers 0..51: rank = (c >> 2) + 2, suit = c & 3.
 * Scores are identical to `evaluate5().score` / `bestHand().score`.
 */
import { Card, SUITS } from './cards';

/** The joker's integer (wild-card games). */
export const JOKER_INT = 52;

export function cardToInt(c: Card): number {
  if (c.joker) return JOKER_INT;
  return ((c.rank - 2) << 2) | SUITS.indexOf(c.suit);
}

const rankCounts = new Int8Array(15);
const suitCounts = new Int8Array(4);
const suitMasks = new Int32Array(4);

function score(cat: number, a = 0, b = 0, c = 0, d = 0, e = 0): number {
  return ((((cat * 15 + a) * 15 + b) * 15 + c) * 15 + d) * 15 + e;
}

function straightHigh(mask: number): number {
  for (let hi = 14; hi >= 6; hi--) {
    const need = 0b11111 << (hi - 4);
    if ((mask & need) === need) return hi;
  }
  const wheel = (1 << 14) | (1 << 2) | (1 << 3) | (1 << 4) | (1 << 5);
  return (mask & wheel) === wheel ? 5 : 0;
}

function topBits(mask: number, n: number, out: number[]): void {
  out.length = 0;
  for (let r = 14; r >= 2 && out.length < n; r--) if (mask & (1 << r)) out.push(r);
}

const tmp: number[] = [];

export function fastScore(cards: ArrayLike<number>, count = cards.length): number {
  rankCounts.fill(0);
  suitCounts.fill(0);
  suitMasks.fill(0);
  let rankMask = 0;
  for (let i = 0; i < count; i++) {
    const c = cards[i];
    const r = (c >> 2) + 2;
    const s = c & 3;
    rankCounts[r]++;
    suitCounts[s]++;
    suitMasks[s] |= 1 << r;
    rankMask |= 1 << r;
  }
  // Flush / straight flush
  for (let s = 0; s < 4; s++) {
    if (suitCounts[s] >= 5) {
      const sh = straightHigh(suitMasks[s]);
      if (sh) return score(8, sh);
      topBits(suitMasks[s], 5, tmp);
      const flush = score(5, tmp[0], tmp[1], tmp[2], tmp[3], tmp[4]);
      // A flush can't coexist with quads/full house from 7 cards unless 2+ more cards... check them:
      const better = pairedScore(rankMask);
      return better > flush ? better : flush;
    }
  }
  const sh = straightHigh(rankMask);
  const paired = pairedScore(rankMask);
  if (sh) {
    const st = score(4, sh);
    return paired > st ? paired : st;
  }
  return paired;
}

/** Best non-flush, non-straight score from the current rankCounts. */
function pairedScore(rankMask: number): number {
  let quad = 0, trip1 = 0, trip2 = 0, pair1 = 0, pair2 = 0, pair3 = 0;
  for (let r = 14; r >= 2; r--) {
    const n = rankCounts[r];
    if (n === 4) quad = r;
    else if (n === 3) { if (!trip1) trip1 = r; else if (!trip2) trip2 = r; }
    else if (n === 2) { if (!pair1) pair1 = r; else if (!pair2) pair2 = r; else if (!pair3) pair3 = r; }
  }
  if (quad) {
    topBits(rankMask & ~(1 << quad), 1, tmp);
    return score(7, quad, tmp[0]);
  }
  if (trip1 && (trip2 || pair1)) return score(6, trip1, Math.max(trip2, pair1));
  if (trip1) {
    topBits(rankMask & ~(1 << trip1), 2, tmp);
    return score(3, trip1, tmp[0], tmp[1]);
  }
  if (pair1 && pair2) {
    topBits(rankMask & ~(1 << pair1) & ~(1 << pair2), 1, tmp);
    return score(2, pair1, pair2, tmp[0]);
  }
  if (pair1) {
    topBits(rankMask & ~(1 << pair1), 3, tmp);
    return score(1, pair1, tmp[0], tmp[1], tmp[2]);
  }
  topBits(rankMask, 5, tmp);
  return score(0, tmp[0], tmp[1], tmp[2], tmp[3], tmp[4]);
}

const five = new Int32Array(5);
/**
 * Omaha score: best of (2 of the 4 hole cards) + (3 of the board cards).
 * Same scale as fastScore. Board may have 3 to 5 cards.
 */
export function omahaFastScore(hole: ArrayLike<number>, board: ArrayLike<number>, boardCount = board.length): number {
  let best = -1;
  const nh = hole.length;
  for (let a = 0; a < nh - 1; a++)
    for (let b = a + 1; b < nh; b++)
      for (let x = 0; x < boardCount - 2; x++)
        for (let y = x + 1; y < boardCount - 1; y++)
          for (let z = y + 1; z < boardCount; z++) {
            five[0] = hole[a];
            five[1] = hole[b];
            five[2] = board[x];
            five[3] = board[y];
            five[4] = board[z];
            const s = fastScore(five, 5);
            if (s > best) best = s;
          }
  return best;
}
