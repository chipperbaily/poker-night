import { describe, expect, it } from 'vitest';
import {
  advance, advanceAll, applyAction, createGame, fullDeck, GameState, getLegalActions, getPlayerView, parseCards,
  PlayerAction, Rng, sameCard, startHand, TableConfig, totalChips, Card,
} from '../src/engine';

const cfg = (over: Partial<TableConfig> = {}): TableConfig => ({
  variantId: 'holdem', bettingId: 'no-limit', smallBlind: 5, bigBlind: 10, ante: 0, startingStack: 1000, ...over,
});

function game(n: number, stacks?: number[], over: Partial<TableConfig> = {}): GameState {
  return createGame(
    cfg(over),
    Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, isHuman: i === 0, stack: stacks?.[i] })),
    42,
  );
}

/** Build a deck: hole cards in deal order (one card per player per round, from left of dealer), then board. */
function stackedDeck(cards: string): Card[] {
  const front = parseCards(cards);
  return [...front, ...fullDeck().filter((c) => !front.some((f) => sameCard(f, c)))];
}

function act(s: GameState, a: PlayerAction): GameState {
  return advanceAll(applyAction(s, s.hand!.toAct!, a));
}

describe('hand setup', () => {
  it('posts blinds and sets first to act (3 players)', () => {
    const s = startHand(game(3));
    const h = s.hand!;
    expect(h.dealerSeat).toBe(0);
    expect(h.sbSeat).toBe(1);
    expect(h.bbSeat).toBe(2);
    expect(s.seats[1].betThisStreet).toBe(5);
    expect(s.seats[2].betThisStreet).toBe(10);
    expect(h.toAct).toBe(0);
    expect(s.seats.every((p) => p.holeCards.length === 2)).toBe(true);
  });

  it('heads-up: dealer is small blind and acts first preflop, last postflop', () => {
    let s = startHand(game(2));
    expect(s.hand!.dealerSeat).toBe(0);
    expect(s.hand!.sbSeat).toBe(0);
    expect(s.hand!.toAct).toBe(0);
    s = act(s, { type: 'call' });
    expect(s.hand!.toAct).toBe(1); // BB option
    s = act(s, { type: 'check' });
    expect(s.hand!.street).toBe('flop');
    expect(s.hand!.toAct).toBe(1);
  });

  it('button moves each hand', () => {
    let s = startHand(game(3));
    s = act(s, { type: 'fold' });
    s = act(s, { type: 'fold' });
    expect(s.hand!.phase).toBe('complete');
    s = startHand(s);
    expect(s.hand!.dealerSeat).toBe(1);
  });
});

describe('pauses between rounds', () => {
  it('stops after the last action of a round until advance() is called', () => {
    let s = startHand(game(2));
    s = applyAction(s, 0, { type: 'call' });
    s = applyAction(s, 1, { type: 'check' });
    expect(s.hand!.phase).toBe('street-end');
    expect(s.hand!.board).toHaveLength(0);
    expect(getLegalActions(s)).toBeNull();
    s = advance(s);
    expect(s.hand!.phase).toBe('betting');
    expect(s.hand!.board).toHaveLength(3);
  });

  it('pauses before each card when everyone is all-in', () => {
    let s = startHand(game(2));
    s = applyAction(s, 0, { type: 'raise', to: 1000 });
    s = applyAction(s, 1, { type: 'call' });
    const boards: number[] = [];
    while (s.hand!.phase === 'street-end') {
      boards.push(s.hand!.board.length);
      s = advance(s);
    }
    expect(boards).toEqual([0, 3, 4, 5]);
    expect(s.hand!.phase).toBe('complete');
  });

  it('pauses after the last fold before awarding the pot', () => {
    let s = startHand(game(2));
    s = applyAction(s, 0, { type: 'fold' });
    expect(s.hand!.phase).toBe('street-end');
    s = advance(s);
    expect(s.hand!.phase).toBe('complete');
    expect(s.seats[1].stack).toBe(1005);
  });
});

describe('betting', () => {
  it('BB gets option after limps', () => {
    let s = startHand(game(3));
    s = act(s, { type: 'call' });
    s = act(s, { type: 'call' });
    expect(s.hand!.toAct).toBe(2);
    expect(getLegalActions(s)!.canCheck).toBe(true);
  });

  it('min raise in no-limit', () => {
    let s = startHand(game(3));
    const l = getLegalActions(s)!;
    expect(l.minRaiseTo).toBe(20);
    expect(l.maxRaiseTo).toBe(1000);
    s = act(s, { type: 'raise', to: 50 });
    expect(getLegalActions(s)!.minRaiseTo).toBe(90);
  });

  it('rejects illegal actions', () => {
    const s = startHand(game(3));
    expect(() => act(s, { type: 'check' })).toThrow();
    expect(() => act(s, { type: 'raise', to: 15 })).toThrow();
    expect(() => applyAction(s, 1, { type: 'call' })).toThrow();
  });

  it('fixed limit sizes and cap', () => {
    let s = startHand(game(3, undefined, { bettingId: 'fixed-limit' }));
    let l = getLegalActions(s)!;
    expect([l.minRaiseTo, l.maxRaiseTo]).toEqual([20, 20]);
    s = act(s, { type: 'raise', to: 20 });
    s = act(s, { type: 'raise', to: 30 });
    s = act(s, { type: 'raise', to: 40 });
    l = getLegalActions(s)!; // 4 bets made: capped
    expect(l.canRaise).toBe(false);
  });

  it('pot limit max raise', () => {
    const s = startHand(game(3, undefined, { bettingId: 'pot-limit' }));
    // pot 15, call 10 -> pot 25, raise to 10 + 25 = 35
    expect(getLegalActions(s)!.maxRaiseTo).toBe(35);
  });

  it('short all-in raise does not reopen betting', () => {
    // P0 dealer, P1 SB, P2 BB with 25 behind... P2 short
    let s = startHand(game(3, [1000, 1000, 1000]));
    s = act(s, { type: 'raise', to: 100 }); // P0
    s = act(s, { type: 'call' }); // P1
    s = act(s, { type: 'call' }); // P2
    // flop: P1 first
    expect(s.hand!.street).toBe('flop');
    s = startHand(game(3, [1000, 1000, 130])); // fresh: P2 stack 130
    s = act(s, { type: 'raise', to: 100 }); // P0 raises to 100
    s = act(s, { type: 'call' }); // P1 calls 100
    s = act(s, { type: 'raise', to: 130 }); // P2 all-in for 130: short raise of 30
    expect(s.hand!.toAct).toBe(0);
    const l = getLegalActions(s)!;
    expect(l.canCall).toBe(true);
    expect(l.canRaise).toBe(false);
  });

  it('returns an uncalled bet', () => {
    let s = startHand(game(2));
    s = act(s, { type: 'raise', to: 500 });
    s = act(s, { type: 'fold' });
    expect(s.seats[0].stack).toBe(1010);
    expect(s.seats[1].stack).toBe(990);
  });
});

describe('showdown', () => {
  it('awards pot to best hand with explanation', () => {
    // heads-up, dealer P0. Deal order from left of dealer: P1, P0, P1, P0.
    const deck = stackedDeck('Kc Ac Kd Ad 2s 7h 9c Jd 3h');
    let s = startHand(game(2), { deck });
    expect(s.seats[0].holeCards.map((c) => c.rank)).toEqual([14, 14]);
    s = act(s, { type: 'call' });
    s = act(s, { type: 'check' });
    for (let i = 0; i < 6; i++) s = act(s, { type: 'check' });
    const r = s.hand!.result!;
    expect(r.reason).toBe('showdown');
    expect(r.pots[0].winners).toEqual([0]);
    expect(r.pots[0].winningHand).toBe('Pair of Aces');
    expect(r.pots[0].explanation[0]).toBe("P0's Pair of Aces beats P1's Pair of Kings (higher pair)");
    expect(s.seats[0].stack).toBe(1010);
  });

  it('split pot when board plays', () => {
    const deck = stackedDeck('2c 3c 2d 3d As Ks Qs Js Ts');
    let s = startHand(game(2), { deck });
    s = act(s, { type: 'call' });
    s = act(s, { type: 'check' });
    for (let i = 0; i < 6; i++) s = act(s, { type: 'check' });
    expect(s.hand!.result!.pots[0].winners.sort()).toEqual([0, 1]);
    expect(s.seats[0].stack).toBe(1000);
  });

  it('side pot: short stack wins main, bigger stack wins side', () => {
    // 3 players, dealer P0, SB P1, BB P2. Deal order: P1,P2,P0,P1,P2,P0
    // P1 (short) gets AA, P2 gets KK, P0 gets 72.
    const deck = stackedDeck('Ac Kc 7d Ad Kd 2h 3s 8h 9c Js 4d');
    let s = startHand(game(3, [1000, 100, 1000]), { deck });
    s = act(s, { type: 'raise', to: 300 }); // P0
    s = act(s, { type: 'call' }); // P1 all-in 100
    s = act(s, { type: 'call' }); // P2 calls 300
    // P0 and P2 check it down
    while (s.hand!.phase === 'betting') s = act(s, { type: 'check' });
    const r = s.hand!.result!;
    expect(r.pots).toHaveLength(2);
    expect(r.pots[0]).toMatchObject({ amount: 300, winners: [1] });
    expect(r.pots[1]).toMatchObject({ amount: 400, winners: [2] });
    expect(s.seats.map((p) => p.stack)).toEqual([700, 300, 1100]);
  });

  it('runs out the board when everyone is all-in', () => {
    let s = startHand(game(2));
    s = act(s, { type: 'raise', to: 1000 });
    s = act(s, { type: 'call' });
    expect(s.hand!.phase).toBe('complete');
    expect(s.hand!.board).toHaveLength(5);
    expect(totalChips(s)).toBe(2000);
  });
});

describe('fairness', () => {
  it('player view hides other hole cards and the deck', () => {
    const s = startHand(game(4));
    const v = getPlayerView(s, 1);
    expect(v.seats[1].holeCards).toHaveLength(2);
    expect(v.seats[0].holeCards).toHaveLength(0);
    expect(v.seats[2].holeCards).toHaveLength(0);
    expect(v.hand!.deck).toHaveLength(0);
    expect(v.rngState).toBe(0);
  });

  it('does not mutate input state', () => {
    const s = startHand(game(3));
    const snap = JSON.stringify(s);
    act(s, { type: 'raise', to: 40 });
    expect(JSON.stringify(s)).toBe(snap);
  });
});

describe('fuzz: random legal play keeps invariants', () => {
  it('10,000 random hands across configs', () => {
    const rng = new Rng(7);
    const structures = ['no-limit', 'pot-limit', 'fixed-limit'];
    let hands = 0;
    for (let g = 0; g < 200; g++) {
      const n = 2 + rng.int(6);
      const stacks = Array.from({ length: n }, () => 1 + rng.int(400));
      let s = game(n, stacks, { bettingId: structures[g % 3], ante: g % 5 === 0 ? 1 : 0 });
      const total = totalChips(s);
      for (let k = 0; k < 50 && s.seats.filter((p) => p.stack > 0).length >= 2; k++) {
        s = advanceAll(startHand(s));
        let guard = 0;
        while (s.hand!.phase === 'betting') {
          expect(totalChips(s)).toBe(total);
          const l = getLegalActions(s)!;
          expect(l).not.toBeNull();
          const r = rng.next();
          let a: PlayerAction;
          if (l.canRaise && r < 0.3) {
            a = { type: 'raise', to: l.minRaiseTo! + rng.int(l.maxRaiseTo! - l.minRaiseTo! + 1) };
          } else if (r < 0.45 && l.canCall) a = { type: 'fold' };
          else a = l.canCheck ? { type: 'check' } : { type: 'call' };
          s = advanceAll(applyAction(s, l.seat, a));
          if (++guard > 500) throw new Error('hand did not terminate');
        }
        expect(totalChips(s)).toBe(total);
        expect(s.seats.every((p) => p.stack >= 0)).toBe(true);
        const net = s.hand!.result!.netChange.reduce((a, b) => a + b, 0);
        expect(net).toBe(0);
        // No duplicate cards anywhere
        const all = [...s.hand!.board, ...s.seats.flatMap((p) => p.holeCards)].map((c) => c.rank + c.suit);
        expect(new Set(all).size).toBe(all.length);
        hands++;
      }
    }
    expect(hands).toBeGreaterThan(1000);
  });
});
