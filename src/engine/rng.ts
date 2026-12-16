/**
 * Small seeded PRNG (mulberry32). The state is a single 32-bit integer so it
 * can be stored inside GameState and saved/restored, which makes every hand
 * reproducible from a save.
 */
export function nextRandom(state: number): { value: number; state: number } {
  let t = (state + 0x6d2b79f5) | 0;
  const newState = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { value, state: newState };
}

/** Mutable wrapper for code that draws many numbers in a row. */
export class Rng {
  constructor(public state: number) {}
  next(): number {
    const r = nextRandom(this.state);
    this.state = r.state;
    return r.value;
  }
  int(maxExclusive: number): number {
    return Math.floor(this.next() * maxExclusive);
  }
}

export function randomSeed(): number {
  return (Math.random() * 2 ** 32) >>> 0;
}
