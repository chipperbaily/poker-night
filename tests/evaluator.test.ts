import { describe, expect, it } from 'vitest';
import { bestHand, evaluate5, explainComparison, HandCategory, parseCards } from '../src/engine';

const ev = (s: string) => evaluate5(parseCards(s));
const best = (s: string) => bestHand(parseCards(s));

describe('evaluate5', () => {
  it.each([
    ['As Ks Qs Js Ts', HandCategory.StraightFlush, 'Royal Flush'],
    ['5d 4d 3d 2d Ad', HandCategory.StraightFlush, 'Straight Flush, Five high'],
    ['9c 9d 9h 9s 2c', HandCategory.FourOfAKind, 'Four of a Kind, Nines'],
    ['Kc Kd Kh 7s 7c', HandCategory.FullHouse, 'Full House, Kings full of Sevens'],
    ['Ah 9h 7h 4h 2h', HandCategory.Flush, 'Flush, Ace high'],
    ['9c 8d 7h 6s 5c', HandCategory.Straight, 'Straight, Nine high'],
    ['Ac 2d 3h 4s 5c', HandCategory.Straight, 'Straight, Five high'],
    ['Qc Qd Qh 7s 2c', HandCategory.ThreeOfAKind, 'Three of a Kind, Queens'],
    ['Jc Jd 4h 4s Ac', HandCategory.TwoPair, 'Two Pair, Jacks and Fours'],
    ['Ac Ad 9h 4s 2c', HandCategory.OnePair, 'Pair of Aces'],
    ['Ac Jd 9h 4s 2c', HandCategory.HighCard, 'High Card, Ace'],
  ])('%s → %s', (cards, cat, desc) => {
    const h = ev(cards);
    expect(h.category).toBe(cat);
    expect(h.description).toBe(desc);
  });

  it('orders categories correctly', () => {
    const order = [
      'Ac Jd 9h 4s 2c', 'Ac Ad 9h 4s 2c', 'Jc Jd 4h 4s Ac', 'Qc Qd Qh 7s 2c', '9c 8d 7h 6s 5c',
      'Ah 9h 7h 4h 2h', 'Kc Kd Kh 7s 7c', '9c 9d 9h 9s 2c', 'As Ks Qs Js Ts',
    ].map(ev);
    for (let i = 1; i < order.length; i++) expect(order[i].score).toBeGreaterThan(order[i - 1].score);
  });

  it('wheel is the lowest straight', () => {
    expect(ev('6c 5d 4h 3s 2c').score).toBeGreaterThan(ev('Ac 2d 3h 4s 5c').score);
  });

  it('kickers decide', () => {
    expect(ev('Ac Ad Kh 4s 2c').score).toBeGreaterThan(ev('Ah As Qh 9s 8c').score);
    expect(ev('Jc Jd 4h 4s Ac').score).toBeGreaterThan(ev('Jh Js 4c 4d Kc').score);
    expect(ev('Ac Ad Kh 4s 2c').score).toBe(ev('Ah As Kd 4c 2d').score);
  });
});

describe('bestHand from 7 cards', () => {
  it('finds a flush over a straight', () => {
    expect(best('Ah 2h 3h 4s 5h 9h Kc').description).toBe('Flush, Ace high');
  });
  it('board plays', () => {
    const a = best('2c 3d As Ks Qs Js Ts');
    expect(a.description).toBe('Royal Flush');
  });
  it('picks best two pair of three pairs', () => {
    expect(best('Ac Ad Kc Kd Qc Qd 2s').description).toBe('Two Pair, Aces and Kings');
  });
  it('picks best full house from two trips', () => {
    expect(best('Ac Ad Ah Kc Kd Kh 2s').description).toBe('Full House, Aces full of Kings');
  });
});

describe('explainComparison', () => {
  it('different categories', () => {
    expect(explainComparison(ev('Ah 9h 7h 4h 2h'), ev('9c 8d 7h 6s 5c'))).toBe('Flush beats Straight');
  });
  it('same category, different rank', () => {
    expect(explainComparison(ev('Ac Ad 9h 4s 2c'), ev('Kc Kd 9h 4s 2c'))).toBe('Pair of Aces beats Pair of Kings');
  });
  it('kicker', () => {
    expect(explainComparison(ev('Ac Ad Kh 4s 2c'), ev('Ah As Qh 9s 8c'))).toBe(
      'Both have Pair of Aces; King kicker beats Queen kicker',
    );
  });
  it('tie', () => {
    expect(explainComparison(ev('Ac Ad Kh 4s 2c'), ev('Ah As Kd 4c 2d'))).toContain('split pot');
  });
});
