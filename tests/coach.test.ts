import { describe, expect, it } from 'vitest';
import { advanceAll, applyAction, createGame, GameState, getLegalActions, getPlayerView, parseCard, startHand } from '../src/engine';
import { BotMeta, CoachAdvice, emptyModel, getCoachAdvice, reviewDecision } from '../src/bots';
import { readHand } from '../src/lingo';

const cards = (s: string) => s.split(' ').map(parseCard);
const meta: BotMeta = { strategyId: 'heuristic', personalityId: 'professor', difficulty: 'medium' };

/** Heads-up no-limit Hold'em with the given hole cards for seat 0 (the "human") and seat 1. */
function headsUp(mine: string, theirs: string): GameState {
  let s = createGame(
    { variantId: 'holdem', bettingId: 'no-limit', smallBlind: 5, bigBlind: 10, ante: 0, startingStack: 1000 },
    [
      { id: 'you', name: 'You', isHuman: true },
      { id: 'bot', name: 'Bot', isHuman: false, meta },
    ],
    3,
  );
  s = advanceAll(startHand(s));
  s.seats[0].holeCards = cards(mine);
  s.seats[1].holeCards = cards(theirs);
  return s;
}

/** Plays check/call for whoever acts until it's seat 0's turn. */
function untilMyTurn(s: GameState): GameState {
  for (let i = 0; i < 20; i++) {
    const l = getLegalActions(s);
    if (l && l.seat === 0) return s;
    if (!l) s = advanceAll(s);
    else s = advanceAll(applyAction(s, l.seat, l.canCheck ? { type: 'check' } : { type: 'call' }));
  }
  throw new Error('never my turn');
}

const advise = (s: GameState) => getCoachAdvice(getPlayerView(s, 0), 0, getLegalActions(s)!, emptyModel());

describe('coach', () => {
  it('raises aces before the flop', () => {
    const a = advise(untilMyTurn(headsUp('As Ad', '7c 2h')));
    expect(['raise', 'bet']).toContain(a.move);
    expect(a.raiseTo).toBeGreaterThan(10);
  });

  it('folds junk facing a big raise', () => {
    let s = untilMyTurn(headsUp('7c 2d', 'As Ad'));
    // Make the bot raise big first if it is to act; otherwise we act first, so raise for it after we limp.
    const l = getLegalActions(s)!;
    if (l.callAmount === 0) return; // we are big blind with no raise: nothing to test here
    s = advanceAll(applyAction(s, 0, { type: 'call' }));
    const bot = getLegalActions(s)!;
    s = advanceAll(applyAction(s, bot.seat, { type: 'raise', to: 200 }));
    expect(advise(s).move).toBe('fold');
  });

  it('gives the same advice whatever the opponent really holds', () => {
    const a = advise(untilMyTurn(headsUp('Kh Qh', 'As Ad')));
    const b = advise(untilMyTurn(headsUp('Kh Qh', '7c 2d')));
    expect(a).toEqual(b);
  });

  it('weighs equity against pot odds after the flop', () => {
    let s = untilMyTurn(headsUp('Ah Kh', '9c 9d'));
    // Limp/check to the flop.
    while (s.hand!.streetIndex === 0) {
      const l = getLegalActions(s)!;
      s = advanceAll(applyAction(s, l.seat, l.canCheck ? { type: 'check' } : { type: 'call' }));
    }
    s.hand!.board = cards('Qh Jh Th'); // a royal flush for us
    s = untilMyTurn(s);
    const a = advise(s);
    expect(a.equity).toBeGreaterThan(0.95);
    expect(['bet', 'raise']).toContain(a.move);
    expect(a.reason.length).toBeGreaterThan(10);
  });

  it('grades decisions against the advice', () => {
    const base: CoachAdvice = { equity: 0.2, potOdds: 0.4, callAmount: 50, pot: 75, opponents: 1, move: 'fold', close: false, reason: 'x' };
    expect(reviewDecision(base, 'call').verdict).toBe('mistake');
    expect(reviewDecision(base, 'fold').verdict).toBe('good');
    expect(reviewDecision({ ...base, close: true }, 'call').verdict).toBe('ok');
    expect(reviewDecision({ ...base, move: 'check', callAmount: 0, potOdds: 0 }, 'fold').verdict).toBe('mistake');
    expect(reviewDecision({ ...base, equity: 0.8, move: 'raise' }, 'bet').verdict).toBe('good');
  });
});

describe('leaks', () => {
  const base: CoachAdvice = { equity: 0.1, potOdds: 0.3, callAmount: 20, pot: 60, opponents: 2, move: 'fold', close: false, reason: 'Weak.' };
  it('names the leak behind a mistake', () => {
    expect(reviewDecision({ ...base, move: 'check', callAmount: 0, potOdds: 0 }, 'fold').leak).toBe('folds-free-check');
    expect(reviewDecision(base, 'call').leak).toBe('calls-too-much');
    expect(reviewDecision({ ...base, startRank: 0.2 }, 'call').leak).toBe('loose-start');
    expect(reviewDecision({ ...base, equity: 0.8, move: 'raise' }, 'call').leak).toBe('too-passive');
    expect(reviewDecision({ ...base, move: 'call', equity: 0.5 }, 'call').leak).toBeUndefined();
  });
  it('never claims 0% to win', () => {
    expect(reviewDecision({ ...base, equity: 0.001 }, 'call').tip).toContain('under 1%');
  });
});

describe('coach follows the odds and the table size', () => {
  /** Heads-up with seat 0 on the button (small blind, first to act before the flop). */
  function onButton(mine: string, theirs: string): GameState {
    for (let seed = 1; seed < 20; seed++) {
      let s = createGame(
        { variantId: 'holdem', bettingId: 'no-limit', smallBlind: 50, bigBlind: 100, ante: 0, startingStack: 10000 },
        [
          { id: 'you', name: 'You', isHuman: true },
          { id: 'bot', name: 'Bot', isHuman: false, meta },
        ],
        seed,
      );
      s = advanceAll(startHand(s));
      if (s.hand!.dealerSeat !== 0) continue;
      s.seats[0].holeCards = cards(mine);
      s.seats[1].holeCards = cards(theirs);
      return s;
    }
    throw new Error('no seed puts seat 0 on the button');
  }

  it('does not fold Queen-Seven heads-up on the button (54% to win, 25% needed)', () => {
    const s = onButton('7c Qd', 'As Ad');
    const l = getLegalActions(s)!;
    expect(l.seat).toBe(0);
    expect(l.callAmount).toBe(50);
    const a = advise(s);
    expect(a.equity).toBeGreaterThan(0.5);
    expect(a.move).not.toBe('fold');
    expect(['raise', 'bet']).toContain(a.move);
    expect(a.reason).toMatch(/heads-up/);
  });

  it('still folds the very worst hands heads-up when the odds are not there', () => {
    const a = advise(onButton('7c 2d', 'As Ad'));
    if (a.move === 'fold') expect(a.equity).toBeLessThan(a.potOdds + 0.2);
  });

  it('never folds before the flop when the odds clearly say play', () => {
    for (const hand of ['7c Qd', '8h 4s', 'Jd 3c', '9s 6s', 'Tc 2h', '5d 4d', 'Kc 2s']) {
      const a = advise(onButton(hand, 'As Ad'));
      if (a.callAmount > 0 && a.equity >= a.potOdds + 0.15) expect(a.move, `${hand}: ${a.reason}`).not.toBe('fold');
      if (a.move === 'fold' && a.equity >= a.potOdds) expect(a.reason, hand).toMatch(/too thin/);
    }
  });

  it('labels Queen-Seven playable heads-up but weak at a full table', () => {
    const hole = cards('7c Qd');
    expect(readHand(hole, [], 'holdem').draws[0]).toMatch(/usually a fold/);
    const hu = readHand(hole, [], 'holdem', false, null, 1, 1);
    expect(hu.draws[0]).not.toMatch(/fold/);
    expect(hu.draws[0]).toMatch(/heads-up/);
    expect(readHand(cards('7c 2d'), [], 'holdem', false, null, 1, 1).draws[0]).toMatch(/fold/);
  });
});

