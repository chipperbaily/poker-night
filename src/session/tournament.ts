/** Blind levels as multiples of the starting big blind. */
const LEVEL_MULTIPLIERS = [1, 2, 3, 5, 8, 12, 20, 30, 50, 80, 120, 200, 300, 500];

export interface BlindLevel {
  level: number; // 1-based
  smallBlind: number;
  bigBlind: number;
}

export function blindLevelFor(handNumber: number, handsPerLevel: number, baseSmall: number, baseBig: number): BlindLevel {
  const idx = Math.min(Math.floor((handNumber - 1) / Math.max(1, handsPerLevel)), LEVEL_MULTIPLIERS.length - 1);
  const m = LEVEL_MULTIPLIERS[idx];
  return { level: idx + 1, smallBlind: baseSmall * m, bigBlind: baseBig * m };
}
