import { describe, expect, it } from 'vitest';
import {
  advanceAll,
  applyAction,
  applyDraw,
  createGame,
  evaluateBadugi,
  evaluateDeuceSeven,
  evaluateRazz,
  GameState,
  getDrawTurn,
  getLegalActions,
  getPlayerView,
  getVariant,
  parseCard,
  Rng,
  startHand,
  totalChips,
  upCardsOf,
} from '../src/engine';
import { BotMeta, emptyModel, getBotAction, getBotDraw, getCoachAdvice, suggestDraw } from '../src/bots';
import { describeShowdown, readHand } from '../src/lingo';
import { handFacts, lineProblem } from '../src/chat/handFacts';
import { setupLines } from '../src/ui/components/GameGuide';

const cards = (s: string) => s.split(' ').map(parseCard);
const meta: BotMeta = { strategyId: 'heuristic', personalityId: 'professor', difficulty: 'medium' };
const NEW = ['pineapple', 'crazy-pineapple', 'big-o', 'razz', 'deuce-seven', 'badugi', 'pass-trash'];

function table(variantId: string, n: number, bettingId = 'fixed-limit'): GameState {
  return createGame(
    { variantId, bettingId, smallBlind: 5, bigBlind: 10, ante: getVariant(variantId).forcedBets === 'bring-in' ? 1 : 0, startingStack: 1000 },
    Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, isHuman: false, meta })),
    11,
  );
}

/** Everyone checks or calls; card phases pick the first cards allowed. */
function step(s: GameState): GameState {
  const d = getDrawTurn(s);
  if (d) return advanceAll(applyDraw(s, d.seat, Array.from({ length: d.minDiscard }, (_, k) => k)));
  const l = getLegalActions(s)!;
  return advanceAll(applyAction(s, l.seat, l.canCheck ? { type: 'check' } : { type: 'call' }));
}

/** Check/call until `until` is true or the hand ends. */
function playUntil(s: GameState, until: (s: GameState) => boolean = () => false): GameState {
  s = advanceAll(s);
  while (s.hand!.phase !== 'complete' && !until(s)) s = step(s);
  return s;
}

describe('the new games: every hand plays to the end and no chips are lost', () => {
  for (const id of NEW) {
    it(id, async () => {
      let s = table(id, 6);
      const rng = new Rng(3);
      const model = emptyModel();
      for (let h = 0; h < 12; h++) {
        s.seats.forEach((p) => (p.stack = 1000));
        s = advanceAll(startHand(s));
        while (s.hand!.phase !== 'complete') {
          const d = getDrawTurn(s);
          if (d) {
            const pick = getBotDraw(s, () => rng.next());
            expect(pick.length).toBeGreaterThanOrEqual(d.minDiscard);
            expect(pick.length).toBeLessThanOrEqual(d.maxDiscard);
            s = advanceAll(applyDraw(s, d.seat, pick));
          } else s = advanceAll(applyAction(s, s.hand!.toAct!, await getBotAction(s, model, () => rng.next())));
        }
        expect(totalChips(s)).toBe(6000);
        for (const x of s.hand!.result!.hands) expect(x.holeCards.length).toBe({ 'pass-trash': 5, pineapple: 2, 'crazy-pineapple': 2, razz: 7 }[id] ?? getVariant(id).holeCards);
      }
    }, 60000);
  }
});

describe('Pineapple', () => {
  it('throws one card away after the first betting round, before the flop is dealt', () => {
    let s = playUntil(startHand(table('pineapple', 3)), (x) => x.hand!.phase === 'draw');
    const t = getDrawTurn(s)!;
    expect(t.mode).toBe('discard');
    expect([t.minDiscard, t.maxDiscard]).toEqual([1, 1]);
    expect(s.hand!.board).toHaveLength(0);
    expect(() => applyDraw(s, t.seat, [])).toThrow();
    const thrown = s.seats[t.seat].holeCards[2];
    s = applyDraw(s, t.seat, [2]);
    expect(s.seats[t.seat].holeCards).toHaveLength(2);
    expect(s.seats[t.seat].holeCards).not.toContainEqual(thrown);
    s = playUntil(s, (x) => x.hand!.phase === 'betting' && x.hand!.board.length === 3);
    expect(s.seats.every((p) => p.holeCards.length === 2)).toBe(true);
  });

  it('Crazy Pineapple keeps three cards through the flop and throws one before the turn', () => {
    let s = playUntil(startHand(table('crazy-pineapple', 3)), (x) => x.hand!.phase === 'draw');
    expect(s.hand!.board).toHaveLength(3);
    expect(s.seats.every((p) => p.holeCards.length === 3)).toBe(true);
    s = playUntil(s, (x) => x.hand!.phase === 'betting' && x.hand!.board.length === 4);
    expect(s.seats.every((p) => p.holeCards.length === 2)).toBe(true);
  });

  it('the coach and the lingo pick sensible cards to keep', () => {
    let s = playUntil(startHand(table('pineapple', 2)), (x) => x.hand!.phase === 'draw');
    const t = getDrawTurn(s)!;
    s.seats[t.seat].holeCards = cards('As Ah 7c');
    expect(suggestDraw(getPlayerView(s, t.seat), t.seat)).toEqual([2]);
    expect(readHand(cards('As Ah 7c'), [], 'pineapple').draws.join(' ')).toMatch(/throw away 7/);
  });
});

describe('Pass the Trash', () => {
  it('passes 3, 2 and 1 cards to the left, all picked before any card moves', () => {
    let s = playUntil(startHand(table('pass-trash', 3)), (x) => x.hand!.phase === 'draw');
    for (const n of [3, 2, 1]) {
      const before = s.seats.map((p) => p.holeCards.slice());
      const passed: Record<number, string[]> = {};
      for (let k = 0; k < 3; k++) {
        const t = getDrawTurn(s)!;
        expect(t.mode).toBe('pass');
        expect(t.minDiscard).toBe(n);
        expect(t.passTo).toBe((t.seat + 1) % 3);
        const pick = Array.from({ length: n }, (_, j) => j);
        passed[t.seat] = pick.map((j) => JSON.stringify(s.seats[t.seat].holeCards[j]));
        s = applyDraw(s, t.seat, pick);
        // Nobody's cards move until everyone has picked, and nobody else can see the picks.
        if (k < 2) {
          expect(s.seats.map((p) => p.holeCards)).toEqual(before);
          const other = (t.seat + 1) % 3;
          expect(getPlayerView(s, other).hand!.passPicks![t.seat]).toBeNull();
        }
      }
      for (let i = 0; i < 3; i++) {
        expect(s.seats[i].holeCards).toHaveLength(7);
        const from = (i + 2) % 3;
        for (const c of passed[from]) expect(s.seats[i].holeCards.map((x) => JSON.stringify(x))).toContain(c);
      }
    }
    // Then a betting round on the passing street.
    expect([s.hand!.street, s.hand!.phase]).toEqual(['pass', 'betting']);
  });

  it('keeps five cards, then rolls them over one at a time, lowest first', () => {
    let s = playUntil(startHand(table('pass-trash', 3)), (x) => getDrawTurn(x)?.mode === 'discard');
    expect(getDrawTurn(s)!.minDiscard).toBe(2);
    s = playUntil(s, (x) => x.hand!.street === 'roll1' && x.hand!.phase === 'betting');
    for (const p of s.seats) {
      expect(p.holeCards).toHaveLength(5);
      const up = upCardsOf(p);
      expect(up).toHaveLength(1);
      expect(Math.min(...p.holeCards.map((c) => c.rank))).toBe(up[0].rank);
    }
    // Others see only the face-up card.
    const v = getPlayerView(s, 0);
    expect(v.seats[1].holeCards).toHaveLength(1);
    s = playUntil(s, (x) => x.hand!.street === 'roll4' && x.hand!.phase === 'betting');
    for (const p of s.seats) expect(upCardsOf(p)).toHaveLength(4);
  });
});

describe('Razz', () => {
  it('ranks ace-to-five lows: aces low, straights and flushes ignored, pairs bad', () => {
    expect(evaluateRazz(cards('As 2s 3s 4s 5s Kd Kh')).description).toMatch(/wheel/);
    expect(evaluateRazz(cards('7c 5d 4h 2s Ac Kd Kh')).score).toBeGreaterThan(evaluateRazz(cards('8c 4d 3h 2s Ac Kd Qh')).score);
    expect(evaluateRazz(cards('7c 6d 4h 3s 2c Kd Qh')).score).toBeLessThan(evaluateRazz(cards('7c 5d 4h 3s 2c Kd Qh')).score);
    // Any no-pair hand beats a pair.
    expect(evaluateRazz(cards('Kc Qd Jh 9s 8c 8d 8h')).score).toBeGreaterThan(evaluateRazz(cards('2c 2d 3h 3s 4c 4d Ah')).score);
  });

  it('the highest up card brings it in, and the best low showing acts first later', () => {
    const s = table('razz', 3, 'fixed-limit');
    const deck = cards('2c 3c Kd 4c 5c 7h 6c 8c 9h Ts Js Qs Ah Ad As 2d 3d 4d 5d 6d 7d 8d 9d Td Jd Qd Kh Kc Ks Qh Jh Th');
    let g = startHand(s, { deck });
    const bring = g.hand!.events.find((e) => e.kind === 'blind' && e.blind === 'bring-in');
    const ups = g.seats.map((p) => upCardsOf(p)[0].rank);
    expect(bring && bring.kind === 'blind' && ups[bring.seat]).toBe(Math.max(...ups));
    g = playUntil(g, (x) => x.hand!.streetIndex === 1 && x.hand!.phase === 'betting');
    const first = g.hand!.toAct!;
    const showing = (i: number) => upCardsOf(g.seats[i]).map((c) => (c.rank === 14 ? 1 : c.rank));
    const worst = (i: number) => Math.max(...showing(i));
    for (let i = 0; i < 3; i++) if (i !== first) expect(worst(first)).toBeLessThanOrEqual(worst(i));
  });
});

describe('2-7 Triple Draw', () => {
  it('aces are high, straights and flushes are bad, 7-5-4-3-2 is best', () => {
    const v = (s: string) => evaluateDeuceSeven(cards(s)).score;
    expect(v('7c 5d 4h 3s 2c')).toBeGreaterThan(v('7c 6d 4h 3s 2c'));
    expect(v('8c 6d 4h 3s 2c')).toBeLessThan(v('7c 6d 5h 4s 2c'));
    expect(v('As 2d 3h 4s 5c')).toBeLessThan(v('Kc Qd Jh 9s 7c')); // not a wheel: ace high
    expect(v('6c 5d 4h 3s 2c')).toBeLessThan(v('2c 2d 7h 5s 3c')); // a straight is worse than a pair
    expect(v('7c 5c 4c 3c 2c')).toBeLessThan(v('Kc Qd Jh 9s 7c')); // so is a flush
    expect(evaluateDeuceSeven(cards('As 2d 3h 4s 5c')).description).toMatch(/^A-5-4-3-2/);
  });

  it('has three draws, and bots draw toward a low', () => {
    let s = playUntil(startHand(table('deuce-seven', 3)), (x) => x.hand!.phase === 'draw');
    expect(getDrawTurn(s)!.maxDiscard).toBe(5);
    const t = getDrawTurn(s)!;
    s.seats[t.seat].holeCards = cards('Kd Ks 7h 4c 2d');
    expect(getBotDraw(s, () => 0.5).sort()).toEqual([0, 1]);
    s.seats[t.seat].holeCards = cards('7d 5s 4h 3c 2d');
    expect(getBotDraw(s, () => 0.5)).toEqual([]);
    const draws = getVariant('deuce-seven').streets.filter((x) => x.draw);
    expect(draws).toHaveLength(3);
  });
});

describe('Badugi', () => {
  it('more cards of different suits and ranks beat fewer; then lower wins', () => {
    const v = (s: string) => evaluateBadugi(cards(s));
    expect(v('Kc Qd Jh Ts').score).toBeGreaterThan(v('Ac 2c 3d 4h').score);
    expect(v('8c 5d 3h As').score).toBeGreaterThan(v('8c 6d 2h As').score);
    expect(v('4c 3d 2h As').description).toBe('Badugi, 4-3-2-A');
    expect(v('Ac Ad 2c 3h').cards).toHaveLength(3);
  });
});

describe('Big O', () => {
  it('deals five cards and uses exactly two of them', () => {
    const s = startHand(table('big-o', 4, 'pot-limit'));
    expect(s.seats.every((p) => p.holeCards.length === 5)).toBe(true);
    const v = getVariant('big-o');
    // Four hearts in hand and one on board is no flush.
    expect(v.bestHand(cards('Ah Kh Qh Jh 2c'), cards('9h 8c 7d 3s 4s')).category).not.toBe(5);
  });
});

describe('words for the new games', () => {
  it('every new game has a card blurb, a chat description, strategy tips and setup lines', () => {
    for (const id of NEW) {
      const v = getVariant(id);
      expect(v.blurb).toBeTruthy();
      expect(v.talk).toBeTruthy();
      expect(v.strategy?.length).toBeGreaterThan(1);
      expect(v.usualBetting).toBeTruthy();
      expect(setupLines(v).length).toBeGreaterThan(2);
    }
  });

  it('lowball showdowns read as lowball, and table talk about "pairs" is not checked against them', async () => {
    let s = table('razz', 2);
    s = playUntil(startHand(s));
    const d = describeShowdown(s);
    if (s.hand!.result!.reason === 'showdown') {
      expect(d!.subline).toMatch(/beats|both have/);
      const f = handFacts(s, 1)!;
      expect(f.lowball).toBe(true);
      expect(lineProblem('my pair was no good', f)).toBeNull();
      expect(f.badStreets).toEqual(['flop', 'turn']);
    }
    const v = getPlayerView(s, 0);
    expect(() => readHand(v.seats[0].holeCards, [], 'razz')).not.toThrow();
  });

  it('the coach advises in every new game', () => {
    for (const id of NEW) {
      let s = advanceAll(startHand(table(id, 3, id === 'big-o' ? 'pot-limit' : 'fixed-limit')));
      s = playUntil(s, (x) => x.hand!.streetIndex >= 1 && x.hand!.phase === 'betting');
      const l = getLegalActions(s);
      if (!l) continue;
      const a = getCoachAdvice(getPlayerView(s, l.seat), l.seat, l, emptyModel(), 200);
      expect(a.reason.length).toBeGreaterThan(5);
      expect(a.equity).toBeGreaterThanOrEqual(0);
    }
  }, 30000);
});

describe('hard bots at a full table', () => {
  it('never run the deck dry while guessing hands (seven players, every new game)', async () => {
    const errors: unknown[] = [];
    const orig = console.error;
    console.error = (...a: unknown[]) => errors.push(a);
    try {
      for (const id of NEW) {
        let s = createGame(
          { variantId: id, bettingId: 'fixed-limit', smallBlind: 5, bigBlind: 10, ante: getVariant(id).forcedBets === 'bring-in' ? 1 : 0, startingStack: 1000 },
          Array.from({ length: 7 }, (_, i) => ({ id: `h${i}`, name: `H${i}`, isHuman: false, meta: { ...meta, personalityId: 'station', difficulty: 'hard' as const } })),
          5,
        );
        const rng = new Rng(3);
        for (let k = 0; k < 3; k++) {
          s.seats.forEach((p) => (p.stack = 1000));
          s = advanceAll(startHand(s));
          while (s.hand!.phase === 'betting' || s.hand!.phase === 'draw') {
            const d = getDrawTurn(s);
            s = advanceAll(d ? applyDraw(s, d.seat, getBotDraw(s, () => rng.next())) : applyAction(s, s.hand!.toAct!, await getBotAction(s, emptyModel(), () => rng.next())));
          }
        }
      }
    } finally {
      console.error = orig;
    }
    expect(errors).toEqual([]);
  }, 120000);
});
