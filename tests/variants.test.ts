import { describe, expect, it } from 'vitest';
import {
  advanceAll,
  applyAction,
  applyDraw,
  canStartHand,
  Card,
  cardToInt,
  createGame,
  evaluateLow5,
  fullDeck,
  GameState,
  getDrawTurn,
  getLegalActions,
  getPlayerView,
  getVariant,
  HandCategory,
  parseCard,
  Rng,
  shortDeckBestHand,
  shuffle,
  startHand,
  totalChips,
} from '../src/engine';
import { describeEvent } from '../src/ui/describe';
import { BotMeta, emptyModel, getBotAction, getBotDraw, scorerFor } from '../src/bots';

const cards = (s: string) => s.split(' ').map(parseCard);
const meta: BotMeta = { strategyId: 'heuristic', personalityId: 'professor', difficulty: 'medium' };

function table(variantId: string, n: number, bettingId = 'fixed-limit', ante = 0): GameState {
  return createGame(
    { variantId, bettingId, smallBlind: 5, bigBlind: 10, ante, startingStack: 1000 },
    Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, isHuman: false, meta })),
    11,
  );
}

/** Everyone checks or calls to the end (draw games: stand pat). */
function checkDown(s: GameState): GameState {
  s = advanceAll(s);
  for (let guard = 0; guard < 200 && s.hand!.phase !== 'complete'; guard++) {
    const d = getDrawTurn(s);
    if (d) s = applyDraw(s, d.seat, []);
    else {
      const l = getLegalActions(s)!;
      s = applyAction(s, l.seat, l.canCheck ? { type: 'check' } : { type: 'call' });
    }
    s = advanceAll(s);
  }
  return s;
}

describe('Short Deck', () => {
  it('uses a 36-card deck', () => {
    expect(getVariant('short-deck').deck!()).toHaveLength(36);
  });
  it('ranks a flush above a full house and trips above a straight', () => {
    const flush = shortDeckBestHand(cards('Ah 9h'), cards('7h 6h Kh Kd Ks'));
    const boat = shortDeckBestHand(cards('Qc 7d'), cards('7h 6h Kh Kd Ks'));
    expect(flush.category).toBe(HandCategory.Flush);
    expect(boat.category).toBe(HandCategory.FullHouse);
    expect(flush.score).toBeGreaterThan(boat.score);
    const trips = shortDeckBestHand(cards('9c 9d'), cards('9h Ts Jc Qd 6s'));
    const straight = shortDeckBestHand(cards('8c Kd'), cards('9h Ts Jc Qd 6s'));
    expect(trips.category).toBe(HandCategory.ThreeOfAKind);
    expect(straight.category).toBe(HandCategory.Straight);
    expect(trips.score).toBeGreaterThan(straight.score);
  });
  it('counts A-6-7-8-9 as the lowest straight', () => {
    const h = shortDeckBestHand(cards('Ac 6d'), cards('7h 8s 9c Kd Qh'));
    expect(h.category).toBe(HandCategory.Straight);
    expect(h.description).toMatch(/Nine high/);
  });
  it('bot scorer agrees with the reference evaluator', () => {
    const sc = scorerFor('short-deck');
    const rng = new Rng(5);
    for (let k = 0; k < 150; k++) {
      const d = shuffle(getVariant('short-deck').deck!(), rng);
      const hole = d.slice(0, 2);
      const board = d.slice(2, 7);
      expect(sc.hi(hole.map(cardToInt), board.map(cardToInt))).toBe(shortDeckBestHand(hole, board).score);
    }
  });
});

describe('Eight-or-better low', () => {
  it('compares lows from the top card down and needs five different cards 8 or lower', () => {
    const a = evaluateLow5(cards('8c 6d 4h 2s Ac'))!;
    const b = evaluateLow5(cards('8d 7c 3h 2c Ad'))!;
    expect(a.score).toBeLessThan(b.score);
    expect(a.description).toBe('8-6-4-2-A low');
    expect(evaluateLow5(cards('9c 6d 4h 2s Ac'))).toBeNull();
    expect(evaluateLow5(cards('8c 8d 4h 2s Ac'))).toBeNull();
  });
});

describe('Omaha Hi-Lo', () => {
  it('splits the pot between the high and the low', () => {
    // Heads-up: seat 0 is the dealer; cards go seat 1, seat 0, seat 1, ...
    const s0 = 'Qs Qh Js Jd'.split(' ');
    const s1 = 'Ah 2h Kc Kd'.split(' ');
    const deck: Card[] = [];
    for (let r = 0; r < 4; r++) deck.push(parseCard(s1[r]), parseCard(s0[r]));
    deck.push(...cards('3c 5d 8s Qc 9h'));
    const rest = fullDeck().filter((c) => !deck.some((d) => d.rank === c.rank && d.suit === c.suit));
    let s = startHand(table('omaha-hilo', 2, 'pot-limit'), { deck: [...deck, ...rest] });
    s = checkDown(s);
    const pot = s.hand!.result!.pots[0];
    expect(pot.lowWinners).toEqual([1]);
    expect(pot.winners.sort()).toEqual([0, 1]);
    expect(s.hand!.result!.netChange[0]).toBe(0);
    expect(totalChips(s)).toBe(2000);
    // The hand log names each half's own winner and hand.
    const award = s.hand!.events.find((e) => e.kind === 'award');
    const line = award ? describeEvent(award, s.seats) : '';
    expect(line).toMatch(/wins high \(\$\d+\) with .*; .* wins low \(\$\d+\) with .*low/);
  });
});

describe('Seven Card Stud', () => {
  it('posts antes and a bring-in from the lowest face-up card, and hides only face-down cards', () => {
    // Three players, seat 0 deals: order 1, 2, 0. Two down cards each, then one up.
    const order = [1, 2, 0];
    const hands: Record<number, string[]> = { 1: ['Kc', 'Kd', '2c'], 2: ['9s', '9h', 'Ah'], 0: ['4c', '7d', 'Js'] };
    const deck: Card[] = [];
    for (let r = 0; r < 3; r++) for (const p of order) deck.push(parseCard(hands[p][r]));
    const rest = fullDeck().filter((c) => !deck.some((d) => d.rank === c.rank && d.suit === c.suit));
    const s = startHand(table('stud', 3, 'fixed-limit', 1), { deck: [...deck, ...rest] });
    const bring = s.hand!.events.find((e) => e.kind === 'blind' && e.blind === 'bring-in');
    expect(bring && bring.kind === 'blind' && bring.seat).toBe(1);
    expect(s.hand!.toAct).toBe(2);
    expect(s.seats[1].faceUp).toEqual([false, false, true]);
    const view = getPlayerView(s, 2);
    expect(view.seats[1].holeCards).toEqual([parseCard('2c')]);
    // Completing the bring-in is a full small bet.
    const l = getLegalActions(s)!;
    expect(l.minRaiseTo).toBe(10);
  });

  it('deals seven cards by the end and conserves chips', () => {
    let s = startHand(table('stud', 4, 'fixed-limit', 1));
    s = checkDown(s);
    expect(s.hand!.result).toBeTruthy();
    for (const h of s.hand!.result!.hands) expect(h.holeCards).toHaveLength(7);
    expect(totalChips(s)).toBe(4000);
  });
});

describe('Five Card Draw', () => {
  it('lets each player swap cards once, then bets again', () => {
    let s = advanceAll(startHand(table('draw', 3)));
    for (let guard = 0; guard < 50 && s.hand!.phase === 'betting'; guard++) {
      const l = getLegalActions(s)!;
      s = advanceAll(applyAction(s, l.seat, l.canCheck ? { type: 'check' } : { type: 'call' }));
    }
    expect(s.hand!.phase).toBe('draw');
    const t = getDrawTurn(s)!;
    const before = s.seats[t.seat].holeCards.slice();
    s = applyDraw(s, t.seat, [0, 1, 2]);
    const after = s.seats[t.seat].holeCards;
    expect(after).toHaveLength(5);
    expect(after.slice(0, 2)).toEqual(before.slice(3));
    expect(() => applyDraw(s, t.seat, [])).toThrow();
  });
});

describe('bots play every game', () => {
  for (const [variantId, bettingId] of [
    ['short-deck', 'no-limit'],
    ['omaha-hilo', 'pot-limit'],
    ['stud', 'fixed-limit'],
    ['draw', 'fixed-limit'],
    ['draw', 'no-limit'],
  ] as const) {
    it(`${variantId} (${bettingId})`, async () => {
      let s = table(variantId, 5, bettingId, variantId === 'stud' ? 1 : 0);
      const rng = new Rng(9);
      for (let k = 0; k < 12 && canStartHand(s); k++) {
        s = advanceAll(startHand(s));
        for (let guard = 0; guard < 300 && s.hand!.phase !== 'complete'; guard++) {
          const d = getDrawTurn(s);
          if (d) s = applyDraw(s, d.seat, getBotDraw(s, () => rng.next()));
          else {
            const l = getLegalActions(s)!;
            s = applyAction(s, l.seat, await getBotAction(s, emptyModel(), () => rng.next()));
          }
          s = advanceAll(s);
        }
        expect(s.hand!.phase).toBe('complete');
        expect(totalChips(s)).toBe(5000);
      }
    }, 30000);
  }
});
