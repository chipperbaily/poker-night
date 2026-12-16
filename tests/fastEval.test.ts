import { describe, expect, it } from 'vitest';
import { bestHand, cardToInt, fastScore, fullDeck, Rng, shuffle } from '../src/engine';

describe('fastScore matches reference evaluator', () => {
  it('50,000 random 7-card hands', () => {
    const rng = new Rng(123);
    for (let i = 0; i < 50000; i++) {
      const cards = shuffle(fullDeck(), rng).slice(0, 7);
      expect(fastScore(cards.map(cardToInt))).toBe(bestHand(cards).score);
    }
  });
  it('5 and 6 card hands', () => {
    const rng = new Rng(9);
    for (let i = 0; i < 5000; i++) {
      const n = 5 + (i % 2);
      const cards = shuffle(fullDeck(), rng).slice(0, n);
      expect(fastScore(cards.map(cardToInt))).toBe(bestHand(cards).score);
    }
  });
});
