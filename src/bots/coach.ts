/**
 * Coach mode: advice for the human player, worked out from exactly what the
 * human can see (their own cards, the board and the betting). It uses the
 * same hand reading as the hard bots, but plays it straight: no personality,
 * no randomness in the choice, and every suggestion comes with a reason.
 */
import { cardToInt, GameState, getVariant, isStudGame, LegalActions, wildRuleFor } from '../engine';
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

/** A chance as a percent. A simulation never proves a hand can't win, so tiny chances read "under 1%". */
const pct = (x: number) => (x >= 0.995 ? 'over 99%' : x < 0.005 ? 'under 1%' : `${Math.round(x * 100)}%`);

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
  // Stud games judge the first round by equity: the up cards on the table matter from the start.
  if (isFirstStreet && !isStudGame(variant)) {
    const rank = startPercentile(variantId, hole, wildRuleFor(view.config, view.hand));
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
  // Judged against your fair share of the pot: with 3 players left, 33% is already average.
  const fair = 1 / (n + 1);
  const vs = n === 1 ? 'heads-up' : `against ${n} players`;
  const share = n === 1 ? '' : `; an even share is ${pct(fair)}`;
  const valueLine = fair + (1 - fair) * 0.25;
  if (toCall === 0) {
    if (equity >= valueLine && legal.canRaise) {
      const frac = equity > 0.8 ? 0.75 : 0.6;
      return { ...base, move: 'bet', raiseTo: potBet(frac), reason: `You're ahead: ${pct(equity)} to win ${vs}${share}. Bet for value so worse hands pay you.` };
    }
    if (!isLast && equity >= fair * 0.8 && n === 1 && legal.canRaise) {
      return { ...base, move: 'check', close: true, reason: `Decent chances (${pct(equity)} heads-up). Check, or bet small as a semi-bluff.` };
    }
    return {
      ...base,
      move: 'check',
      reason:
        equity < fair * 0.85
          ? `Weak hand: ${pct(equity)} to win ${vs}${share}. Take the free card.`
          : `About an even share: ${pct(equity)} to win ${vs}${share}. Check and keep the pot small.`,
    };
  }

  const raiseLine = fair + (1 - fair) * 0.38;
  if (equity >= raiseLine && legal.canRaise) {
    return { ...base, move: 'raise', raiseTo: potBet(0.75), reason: `You're a big favourite: ${pct(equity)} to win ${vs}${share}. Raise.` };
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

/** Kinds of mistakes the coach tracks over time, to find your leaks. */
export type LeakId = 'loose-start' | 'tight-start' | 'calls-too-much' | 'folds-too-much' | 'too-passive' | 'bluffs-too-much' | 'folds-free-check';

export const LEAKS: Record<LeakId, { title: string; tip: string }> = {
  'loose-start': {
    title: 'Playing too many starting hands',
    tip: 'Most of your losses start in the first betting round. Fold the bottom half of hands, especially when someone has raised, and play more hands only from late position (near the button).',
  },
  'tight-start': {
    title: 'Folding good starting hands',
    tip: 'You give up on hands worth playing. Strong starts make money over time even when they sometimes lose. Play them, and raise the best ones.',
  },
  'calls-too-much': {
    title: 'Calling without the odds',
    tip: 'Before calling, compare your chance to win with the price: call $20 into a $60 pot and you need to win 25% of the time. If your hand is worse than that, fold, even if you "might" be good.',
  },
  'folds-too-much': {
    title: 'Folding when the price is right',
    tip: 'When the pot is big and the call is small, you only need to win a little to profit. Count the pot odds before folding: cheap calls with a fair chance are winners in the long run.',
  },
  'too-passive': {
    title: 'Not betting strong hands',
    tip: 'When you are ahead, bet. Checking and calling lets weaker hands see free cards and costs you the money they would have paid. Strong hands should build the pot.',
  },
  'bluffs-too-much': {
    title: 'Bluffing too often',
    tip: 'Bluffs work against players who fold, and only some of the time. Bluff less with nothing, and when you do, pick spots where your story makes sense and the opponent folds a lot.',
  },
  'folds-free-check': {
    title: 'Folding when checking is free',
    tip: 'If nobody has bet, you can check and see more cards for free. Never fold when checking costs nothing.',
  },
};

export interface DecisionReview {
  /** Index of the player's action in the hand's event list. */
  eventIndex: number;
  street: string;
  move: CoachMove;
  advice: Pick<CoachAdvice, 'equity' | 'potOdds' | 'move' | 'raiseTo' | 'close' | 'reason' | 'callAmount'>;
  verdict: Verdict;
  tip: string;
  /** The kind of mistake, for the long-term leak finder. */
  leak?: LeakId;
  /** Online tables: whose decision this was (missing: seat 0). */
  seat?: number;
}

const MOVE_WORD: Record<CoachMove, string> = { fold: 'fold', check: 'check', call: 'call', bet: 'bet', raise: 'raise' };

/** Compares what the player did with the coach's suggestion and writes a short tip. */
export function reviewDecision(advice: CoachAdvice, move: CoachMove): { verdict: Verdict; tip: string; leak?: LeakId } {
  const r = reviewOnly(advice, move);
  return { ...r, leak: leakOf(advice, move, r.verdict) };
}

/** Which leak a decision shows (close spots and good plays show none). */
function leakOf(advice: CoachAdvice, move: CoachMove, verdict: Verdict): LeakId | undefined {
  if (verdict === 'good') return undefined;
  const a = advice.move;
  const aggressive = (m: CoachMove) => m === 'bet' || m === 'raise';
  const first = advice.startRank !== undefined;
  if (move === 'fold') return a === 'check' ? 'folds-free-check' : verdict === 'mistake' ? (first ? 'tight-start' : 'folds-too-much') : undefined;
  if (a === 'fold') return move === 'call' ? (first ? 'loose-start' : 'calls-too-much') : 'bluffs-too-much';
  if (aggressive(a) && !aggressive(move)) return 'too-passive';
  if (!aggressive(a) && aggressive(move) && verdict === 'mistake') return 'bluffs-too-much';
  return undefined;
}

function reviewOnly(advice: CoachAdvice, move: CoachMove): { verdict: Verdict; tip: string } {
  const a = advice.move;
  const aggressive = (m: CoachMove) => m === 'bet' || m === 'raise';
  const e = pct(advice.equity);
  const need = pct(advice.potOdds);
  if (a === move || (aggressive(a) && aggressive(move))) return { verdict: 'good', tip: `Good ${MOVE_WORD[move]}. ${advice.reason}` };
  if (advice.close) return { verdict: 'ok', tip: `Close spot: the coach leaned ${MOVE_WORD[a]}, but ${MOVE_WORD[move]} is fine too. ${advice.reason}` };
  // The odds only make the case when they agree with the advice (early rounds also weigh the starting hand).
  const oddsSayCall = advice.callAmount > 0 && advice.equity >= advice.potOdds;
  if (move === 'fold') {
    if (a === 'check') return { verdict: 'mistake', tip: 'You folded when you could check for free. Never fold when checking costs nothing.' };
    return {
      verdict: 'mistake',
      tip: oddsSayCall ? `Folded too soon: you'd win about ${e} and needed only ${need}. ${advice.reason}` : `Folded a hand worth playing. ${advice.reason}`,
    };
  }
  if (a === 'fold') {
    if (move === 'call')
      return {
        verdict: 'mistake',
        tip: !oddsSayCall && advice.callAmount > 0 ? `Expensive call: you needed ${need} but would win only about ${e}. Folding saves chips here.` : `The coach would fold here. ${advice.reason}`,
      };
    return { verdict: 'mistake', tip: `Risky ${MOVE_WORD[move]}: with about ${e} to win, this only works if they fold. ${advice.reason}` };
  }
  if (aggressive(a)) return { verdict: 'ok', tip: `You could have ${a === 'bet' ? 'bet' : 'raised'} here: with about ${e} to win, make them pay to see more.` };
  // The coach wanted check/call and the player bet or raised.
  if (advice.equity >= 0.4) return { verdict: 'ok', tip: `Aggressive, but reasonable with about ${e} to win. The coach preferred to ${MOVE_WORD[a]} and keep the pot smaller.` };
  return { verdict: 'mistake', tip: `Bluffy ${MOVE_WORD[move]} with about ${e} to win. Pick bluffs where opponents fold often.` };
}
