/**
 * Coach mode: advice for the human player, worked out from exactly what the
 * human can see (their own cards, the board and the betting). It uses the
 * same hand reading as the hard bots, but plays it straight: no personality,
 * no randomness in the choice, and every suggestion comes with a reason.
 */
import { cardToInt, GameState, getVariant, LegalActions } from '../engine';
import { startPercentile } from './games';
import { liveOpponents, preflopActions, seatEquity } from './handStrength';
import { OpponentModel } from './opponentModel';

export type CoachMove = 'fold' | 'check' | 'call' | 'bet' | 'raise';

export interface CoachAdvice {
  /** Chance to win (split pots count as a share), 0..1 */
  equity: number;
  /** Share of the final pot you must win for a call to break even (0 when nothing to call). */
  potOdds: number;
  callAmount: number;
  pot: number;
  opponents: number;
  move: CoachMove;
  /** Suggested total bet for 'bet'/'raise'. */
  raiseTo?: number;
  /** True when it's a close spot and the other choice is fine too. */
  close: boolean;
  /** One short, plain-English reason. */
  reason: string;
  /** Preflop only: how the starting hand ranks (0..1, 1 = best). */
  startRank?: number;
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/** Fixed-seed random so the advice doesn't flicker between renders. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

/**
 * Advice for `seat`. Pass getPlayerView(state, seat) as `view`, so the coach
 * never knows anything the player doesn't.
 */
export function getCoachAdvice(view: GameState, seat: number, legal: LegalActions, model: OpponentModel, iterations = 1500): CoachAdvice {
  const h = view.hand!;
  const me = view.seats[seat];
  const variantId = view.config.variantId;
  const variant = getVariant(variantId);
  const hole = me.holeCards.map(cardToInt);
  const opponents = liveOpponents(view, seat);
  const n = Math.max(1, opponents.length);
  const pot = legal.potTotal;
  const toCall = legal.callAmount;
  const potOdds = toCall > 0 ? toCall / (pot + toCall) : 0;
  const seed = hole.reduce((a, c) => a * 53 + c, h.number) + h.board.length * 7919 + h.events.length;
  const equity = seatEquity(view, seat, model, { iterations, usesModel: true, readsBets: 1 }, seeded(seed));
  const isFirstStreet = h.streetIndex === 0;
  const isLast = h.streetIndex === variant.streets.length - 1;
  const bb = view.config.bigBlind;

  const sized = (target: number) => {
    if (!legal.canRaise) return undefined;
    const step = view.config.smallBlind || 1;
    return clamp(Math.round(target / step) * step, legal.minRaiseTo!, legal.maxRaiseTo!);
  };
  const potBet = (fraction: number) => sized(legal.currentBet + (pot + toCall) * fraction);
  const base = { equity, potOdds, callAmount: toCall, pot, opponents: opponents.length, close: false };
  const passive = (): CoachMove => (legal.canCheck ? 'check' : 'fold');

  // ------------- First betting round: judge the starting hand.
  if (isFirstStreet && variantId !== 'stud') {
    const rank = startPercentile(variantId, hole);
    const top = rank >= 0.5 ? `top ${Math.max(1, Math.round((1 - rank) * 100))}% of starting hands` : `bottom ${Math.max(1, Math.round(rank * 100))}% of starting hands`;
    const { raised } = preflopActions(view);
    const facingRaise = [...raised].some((s) => s !== seat);
    // Play more hands with fewer opponents.
    const shortHanded = (5 - n) * 0.05;
    if (!facingRaise) {
      if (rank >= 0.85 - shortHanded && legal.canRaise) {
        return { ...base, startRank: rank, move: legal.isOpeningBet ? 'bet' : 'raise', raiseTo: sized(Math.max(legal.currentBet, bb) * 3), reason: `Strong start (${top}). Raise to build the pot.` };
      }
      if (rank >= 0.6 - shortHanded) {
        if (legal.canCheck) return { ...base, startRank: rank, move: 'check', reason: `Playable hand (${top}). See the next cards for free.` };
        if (toCall <= bb) return { ...base, startRank: rank, move: 'call', reason: `Playable hand (${top}), and it's cheap to see more.` };
      }
      if (legal.canCheck) return { ...base, startRank: rank, move: 'check', reason: `Weak start (${top}), but checking is free.` };
      if (toCall <= bb / 2 && rank >= 0.45) return { ...base, startRank: rank, move: 'call', close: true, reason: `Only ${toCall} more to see the next cards. A cheap look.` };
      return { ...base, startRank: rank, move: 'fold', reason: `Weak start (${top}). Most players fold these.` };
    }
    if (rank >= 0.96 && legal.canRaise) {
      return { ...base, startRank: rank, move: 'raise', raiseTo: sized(legal.currentBet * 3), reason: `Premium hand (${top}). Re-raise.` };
    }
    const callLine = toCall > me.stack * 0.3 ? 0.93 : 0.8 - shortHanded;
    if (rank >= callLine || (rank >= callLine - 0.1 && equity >= potOdds + 0.1)) {
      return { ...base, startRank: rank, move: legal.canCheck ? 'check' : 'call', close: rank < callLine + 0.04, reason: `Good enough (${top}) to call a raise.` };
    }
    return { ...base, startRank: rank, move: passive(), reason: `Someone raised, and this hand (${top}) isn't strong enough to call.` };
  }

  // ------------- Later rounds (and Stud): equity vs. the price.
  const valueLine = n === 1 ? 0.6 : clamp(1.8 / (n + 1), 0.45, 0.62);
  if (toCall === 0) {
    if (equity >= valueLine && legal.canRaise) {
      const frac = equity > 0.8 ? 0.75 : 0.6;
      return { ...base, move: 'bet', raiseTo: potBet(frac), reason: `You're ahead (${pct(equity)} to win). Bet for value so worse hands pay you.` };
    }
    if (!isLast && equity >= 0.33 && n === 1 && legal.canRaise) {
      return { ...base, move: 'check', close: true, reason: `Decent chances (${pct(equity)}). Check, or bet small as a semi-bluff.` };
    }
    return { ...base, move: 'check', reason: equity < 0.25 ? `Weak hand (${pct(equity)}). Take the free card.` : `Middling hand (${pct(equity)}). Keep the pot small.` };
  }

  const raiseLine = n === 1 ? 0.72 : clamp(0.6 + 0.04 * n, 0.65, 0.85);
  if (equity >= raiseLine && legal.canRaise) {
    return { ...base, move: 'raise', raiseTo: potBet(0.75), reason: `You're a big favourite (${pct(equity)}). Raise.` };
  }
  const edge = equity - potOdds;
  if (edge >= 0) {
    return {
      ...base,
      move: 'call',
      close: edge < 0.05,
      reason: `You win ${pct(equity)} of the time and need ${pct(potOdds)} to break even. ${edge < 0.05 ? 'A close call.' : 'Calling pays off.'}`,
    };
  }
  return {
    ...base,
    move: 'fold',
    close: edge > -0.05,
    reason: `You need ${pct(potOdds)} to break even but win only about ${pct(equity)}. ${edge > -0.05 ? 'Close; folding is slightly better.' : 'Folding saves chips.'}`,
  };
}

export type Verdict = 'good' | 'ok' | 'mistake';

export interface DecisionReview {
  /** Index of the player's action in the hand's event list. */
  eventIndex: number;
  street: string;
  move: CoachMove;
  advice: Pick<CoachAdvice, 'equity' | 'potOdds' | 'move' | 'raiseTo' | 'close' | 'reason' | 'callAmount'>;
  verdict: Verdict;
  tip: string;
}

const MOVE_WORD: Record<CoachMove, string> = { fold: 'fold', check: 'check', call: 'call', bet: 'bet', raise: 'raise' };

/** Compares what the player did with the coach's suggestion and writes a short tip. */
export function reviewDecision(advice: CoachAdvice, move: CoachMove): { verdict: Verdict; tip: string } {
  const a = advice.move;
  const aggressive = (m: CoachMove) => m === 'bet' || m === 'raise';
  const e = pct(advice.equity);
  const need = pct(advice.potOdds);
  if (a === move || (aggressive(a) && aggressive(move))) return { verdict: 'good', tip: `Good ${MOVE_WORD[move]}. ${advice.reason}` };
  if (advice.close) return { verdict: 'ok', tip: `Close spot: the coach leaned ${MOVE_WORD[a]}, but ${MOVE_WORD[move]} is fine too. ${advice.reason}` };
  if (move === 'fold') {
    if (a === 'check') return { verdict: 'mistake', tip: 'You folded when you could check for free. Never fold when checking costs nothing.' };
    return { verdict: 'mistake', tip: `Folded too soon: you'd win about ${e} and needed only ${need}. ${advice.reason}` };
  }
  if (a === 'fold') {
    if (move === 'call') return { verdict: 'mistake', tip: `Expensive call: you needed ${need} but would win only about ${e}. Folding saves chips here.` };
    return { verdict: 'mistake', tip: `Risky ${MOVE_WORD[move]}: with about ${e} to win, this only works if they fold. ${advice.reason}` };
  }
  if (aggressive(a)) return { verdict: 'ok', tip: `You could have ${a === 'bet' ? 'bet' : 'raised'} here: with about ${e} to win, make them pay to see more.` };
  // The coach wanted check/call and the player bet or raised.
  if (advice.equity >= 0.4) return { verdict: 'ok', tip: `Aggressive, but reasonable with about ${e} to win. The coach preferred to ${MOVE_WORD[a]} and keep the pot smaller.` };
  return { verdict: 'mistake', tip: `Bluffy ${MOVE_WORD[move]} with about ${e} to win. Pick bluffs where opponents fold often.` };
}
