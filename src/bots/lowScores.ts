/** Eight-or-better lows on integer cards, for the bots' fast simulations. */

export const lowVal = (c: number) => {
  const r = (c >> 2) + 2;
  return r === 14 ? 1 : r;
};

/** Eight-or-better low from exactly 5 cards: lower is better, Infinity if it doesn't qualify. */
export function low5(a: number, b: number, c: number, d: number, e: number): number {
  const v = [lowVal(a), lowVal(b), lowVal(c), lowVal(d), lowVal(e)];
  let mask = 0;
  for (const x of v) {
    if (x > 8 || mask & (1 << x)) return Infinity;
    mask |= 1 << x;
  }
  v.sort((x, y) => y - x);
  return (((v[0] * 15 + v[1]) * 15 + v[2]) * 15 + v[3]) * 15 + v[4];
}

/** Omaha low: two hole cards + three board cards. */
export function omahaLowScore(hole: ArrayLike<number>, board: ArrayLike<number>, nb = board.length): number {
  let best = Infinity;
  for (let a = 0; a < hole.length - 1; a++)
    for (let b = a + 1; b < hole.length; b++)
      for (let x = 0; x < nb - 2; x++)
        for (let y = x + 1; y < nb - 1; y++)
          for (let z = y + 1; z < nb; z++) {
            const l = low5(hole[a], hole[b], board[x], board[y], board[z]);
            if (l < best) best = l;
          }
  return best;
}

