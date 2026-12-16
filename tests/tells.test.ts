import { describe, expect, it } from 'vitest';
import { CAST, habitsOf, handStrength, pickTell } from '../src/bots';
import { parseCards, Rng } from '../src/engine';

describe('tells', () => {
  it('gives every regular two different, fixed habits', () => {
    for (const c of CAST) {
      const h = habitsOf(c.id);
      expect(h.strong.id).not.toBe(h.weak.id);
      expect(habitsOf(c.id)).toEqual(h);
    }
  });

  it('reads clear strength and weakness only', () => {
    expect(handStrength('holdem', parseCards('As Ad'), [], 0)).toBe('strong');
    expect(handStrength('holdem', parseCards('7d 2c'), [], 0)).toBe('weak');
    expect(handStrength('holdem', parseCards('Ah Kd'), parseCards('Ac Kc 4s'), 1)).toBe('strong');
    expect(handStrength('holdem', parseCards('9h 8d'), parseCards('Ac Kc 4s'), 1)).toBe('weak');
    expect(handStrength('holdem', parseCards('Ah 8d'), parseCards('Ac Kc 4s'), 1)).toBeNull();
  });

  it('easy bots are more honest than hard ones', () => {
    const rng = new Rng(5);
    const honesty = (d: 'easy' | 'hard') => {
      let shown = 0, honest = 0;
      for (let i = 0; i < 4000; i++) {
        const cue = pickTell('victor', d, 'strong', () => rng.next());
        if (!cue) continue;
        shown++;
        if (cue.id === habitsOf('victor').strong.id) honest++;
      }
      return honest / shown;
    };
    expect(honesty('easy')).toBeGreaterThan(0.85);
    expect(honesty('hard')).toBeLessThan(0.7);
  });
});
