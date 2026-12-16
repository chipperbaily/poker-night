import { describe, expect, it } from 'vitest';
import { computePots } from '../src/engine';

describe('computePots', () => {
  it('single pot', () => {
    expect(computePots([100, 100, 100], [true, true, true])).toEqual([{ amount: 300, eligible: [0, 1, 2] }]);
  });
  it('side pot for short all-in', () => {
    expect(computePots([50, 200, 200], [true, true, true])).toEqual([
      { amount: 150, eligible: [0, 1, 2] },
      { amount: 300, eligible: [1, 2] },
    ]);
  });
  it('folded money goes in but folded player is not eligible', () => {
    expect(computePots([30, 100, 100], [false, true, true])).toEqual([{ amount: 230, eligible: [1, 2] }]);
  });
  it('multiple side pots', () => {
    const pots = computePots([10, 50, 100, 100], [true, true, true, true]);
    expect(pots).toEqual([
      { amount: 40, eligible: [0, 1, 2, 3] },
      { amount: 120, eligible: [1, 2, 3] },
      { amount: 100, eligible: [2, 3] },
    ]);
  });
});
