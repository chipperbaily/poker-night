import { describe, expect, it } from 'vitest';
import { basicStrategy, BjState, bjDeal, bjDouble, bjHit, bjMoves, bjSplit, bjStand, Card, handValue, newBlackjack, parseCard, roundNet } from '../src/engine';

const c = (s: string) => s.split(' ').map(parseCard);
/** A table whose next cards come off in this order: you, dealer up, you, dealer hole, then the rest. */
function rigged(order: string, bank = 1000): BjState {
  const s = newBlackjack(1, bank);
  const cards: Card[] = c(order);
  return { ...s, shoe: [...s.shoe.slice(0, 200), ...cards.reverse()] };
}

describe('blackjack', () => {
  it('counts aces as 1 or 11', () => {
    expect(handValue(c('Ah 6d'))).toEqual({ total: 17, soft: true });
    expect(handValue(c('Ah 6d 9c'))).toEqual({ total: 16, soft: false });
    expect(handValue(c('Ah Ad 9c'))).toEqual({ total: 21, soft: true });
    expect(handValue(c('Kh Qd'))).toEqual({ total: 20, soft: false });
  });

  it('pays a blackjack 3 to 2 at once', () => {
    const s = bjDeal(rigged('Ah 9c Kd 7s'), 10);
    expect(s.phase).toBe('done');
    expect(s.hands[0].outcome).toBe('blackjack');
    expect(s.bank).toBe(1015);
    expect(roundNet(s)).toBe(15);
  });

  it('dealer blackjack beats everything but a blackjack', () => {
    const s = bjDeal(rigged('Th As 9d Kc'), 20);
    expect(s.phase).toBe('done');
    expect(s.hands[0].outcome).toBe('lose');
    expect(s.bank).toBe(980);
    const both = bjDeal(rigged('Ah As Kd Kc'), 20);
    expect(both.hands[0].outcome).toBe('push');
    expect(both.bank).toBe(1000);
  });

  it('hits, busts and loses; the dealer does not draw when you are bust', () => {
    let s = bjDeal(rigged('Th 6c 6d 9s 9h 5c'), 10);
    s = bjHit(s);
    expect(s.hands[0].outcome).toBe('bust');
    expect(s.dealer.length).toBe(2);
    expect(s.bank).toBe(990);
  });

  it('dealer hits to 17 and stands on soft 17', () => {
    let s = bjDeal(rigged('Th 6c 8d Ac Kh'), 10);
    s = bjStand(s); // 18 vs A-6 = soft 17: dealer stands
    expect(s.dealer.length).toBe(2);
    expect(s.hands[0].outcome).toBe('win');
    expect(s.bank).toBe(1010);
    let t = bjDeal(rigged('Th 6c 7d 5s 4h'), 10);
    t = bjStand(t); // 17 vs 6-5 -> draws 4 = 15 -> draws again
    expect(handValue(t.dealer).total).toBeGreaterThanOrEqual(17);
  });

  it('doubles: twice the bet, one card, done', () => {
    let s = bjDeal(rigged('6h 6c 5d Ts Kh 8c'), 10);
    expect(bjMoves(s).double).toBe(true);
    s = bjDouble(s);
    expect(s.hands[0].cards.length).toBe(3);
    expect(s.hands[0].bet).toBe(20);
    expect(s.hands[0].outcome).toBe('win'); // 21 vs 16 -> dealer draws 8 = 24 bust
    expect(s.bank).toBe(1020);
  });

  it('splits a pair into two hands; 21 after a split is not a blackjack', () => {
    let s = bjDeal(rigged('8h 9c 8d 8s Kh 3c Ah'), 10);
    expect(bjMoves(s).split).toBe(true);
    s = bjSplit(s);
    expect(s.hands.length).toBe(2);
    expect(s.hands[0].cards.map(String).length).toBe(2);
    s = bjStand(s); // 8+K = 18
    // second hand: 8 + 3 = 11
    expect(handValue(s.hands[1].cards).total).toBe(11);
    s = bjHit(s); // + A = 12
    s = bjStand(s);
    expect(s.phase).toBe('done');
    expect(s.hands.map((h) => h.outcome)).toEqual(['win', 'lose']); // dealer 17
    expect(s.bank).toBe(1000);
  });

  it('split aces get one card each', () => {
    let s = bjDeal(rigged('Ah 9c Ad 7s Kh 5c'), 10);
    s = bjSplit(s);
    expect(s.phase).toBe('done');
    expect(s.hands.map((h) => h.cards.length)).toEqual([2, 2]);
    expect(s.hands[0].outcome).toBe('win'); // A+K = 21 (not a blackjack: paid 1 to 1)
    expect(s.hands[0].payout).toBe(20);
  });

  it("won't let you bet more than you have, or double without the money", () => {
    expect(() => bjDeal(newBlackjack(1, 50), 100)).toThrow();
    const s = bjDeal(rigged('6h 6c 5d Ts', 10), 10);
    expect(bjMoves(s).double).toBe(false);
  });

  it('basic strategy: double 11, split 8s, stand 13 vs 6, hit 16 vs 10', () => {
    expect(basicStrategy(bjDeal(rigged('6h 6c 5d Ts'), 10))).toBe('double');
    expect(basicStrategy(bjDeal(rigged('8h Tc 8d 7s'), 10))).toBe('split');
    expect(basicStrategy(bjDeal(rigged('Th 6c 3d 7s'), 10))).toBe('stand');
    expect(basicStrategy(bjDeal(rigged('Th Tc 6d 7s'), 10))).toBe('hit');
  });

  it('a long session keeps the money straight and reshuffles the shoe', () => {
    let s = newBlackjack(7, 100000);
    let shuffles = 0;
    let net = 0;
    for (let k = 0; k < 2000; k++) {
      const before = s.bank;
      s = bjDeal(s, 10);
      if (s.shuffled) shuffles++;
      while (s.phase === 'play') {
        const a = basicStrategy(s)!;
        s = a === 'hit' ? bjHit(s) : a === 'stand' ? bjStand(s) : a === 'double' ? bjDouble(s) : bjSplit(s);
      }
      expect(s.bank - before).toBe(roundNet(s));
      net += roundNet(s);
    }
    expect(shuffles).toBeGreaterThan(5);
    // Basic strategy loses only about half a percent of the money bet: well within ±10% here.
    expect(Math.abs(net)).toBeLessThan(2000);
  });
});
