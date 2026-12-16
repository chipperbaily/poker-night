/**
 * The built-in bot. Decisions combine:
 *  - hand strength (preflop chart, or Monte Carlo equity after the flop)
 *  - pot odds
 *  - personality (tightness, aggression, bluffing, stickiness)
 *  - on harder levels, what it has learned about each opponent
 * It only ever sees the public view of the game.
 */
import { cardToInt, GameState, getVariant, PlayerAction } from '../engine';
import { estimateEquity } from './equity';
import { tendencies } from './opponentModel';
import { getPersonality } from './personalities';
import { estimateGameEquity, startPercentile } from './games';
import { BotContext, BotStrategy, Difficulty } from './types';

interface Skill {
  iterations: number;
  /** Random error added to its read of hand strength. */
  noise: number;
  /** Uses learned opponent tendencies. */
  usesModel: boolean;
  /** Weight given to correct pot-odds reasoning, 0..1 */
  discipline: number;
  /** How much it reads strength into opponents' bets and calls, 0..1 */
  readsBets: number;
}

export const SKILLS: Record<Difficulty, Skill> = {
  easy: { iterations: 150, noise: 0.22, usesModel: false, discipline: 0.4, readsBets: 0 },
  medium: { iterations: 500, noise: 0.08, usesModel: false, discipline: 0.8, readsBets: 0.7 },
  hard: { iterations: 1200, noise: 0.03, usesModel: true, discipline: 1, readsBets: 1 },
};

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/** Seats that voluntarily put money in preflop this hand, and those that raised. */
function preflopActions(view: GameState) {
  const vpip = new Set<number>();
  const raised = new Set<number>();
  for (const e of view.hand!.events) {
    if (e.kind !== 'action' || e.street !== 'preflop') continue;
    if (e.action === 'call' || e.action === 'raise' || e.action === 'bet') vpip.add(e.seat);
    if (e.action === 'raise' || e.action === 'bet') raised.add(e.seat);
  }
  return { vpip, raised };
}

/** Seats that bet/raised or called after the flop this hand. */
function postflopActions(view: GameState) {
  const aggressors = new Set<number>();
  const callers = new Set<number>();
  for (const e of view.hand!.events) {
    if (e.kind !== 'action' || e.street === 'preflop') continue;
    if (e.action === 'bet' || e.action === 'raise') aggressors.add(e.seat);
    if (e.action === 'call') callers.add(e.seat);
  }
  return { aggressors, callers };
}

/** The last player to bet or raise this street, if any. */
function lastAggressor(view: GameState): number | null {
  const h = view.hand!;
  for (let i = h.events.length - 1; i >= 0; i--) {
    const e = h.events[i];
    if (e.kind === 'street') return null;
    if (e.kind === 'action' && (e.action === 'bet' || e.action === 'raise')) return e.seat;
  }
  return null;
}

/** Five Card Draw: how strong an opponent's hand probably is, judged by how many cards they took. */
function drawFloor(view: GameState, seat: number): number {
  const d = [...view.hand!.events].reverse().find((e) => e.kind === 'draw' && e.seat === seat);
  if (!d || d.kind !== 'draw') return 0.3;
  return d.count === 0 ? 0.9 : d.count === 1 ? 0.6 : d.count === 2 ? 0.8 : 0.5;
}

export const heuristicBot: BotStrategy = {
  id: 'heuristic',
  name: 'Built-in AI',
  decide(ctx: BotContext): PlayerAction {
    const { view, seat, legal, model, random } = ctx;
    const h = view.hand!;
    const me = view.seats[seat];
    const p = getPersonality(ctx.meta.personalityId);
    const skill = SKILLS[ctx.meta.difficulty] ?? SKILLS.medium;
    const bb = view.config.bigBlind;
    const pot = legal.potTotal;
    const toCall = legal.callAmount;
    const potOdds = toCall > 0 ? toCall / (pot + toCall) : 0;
    const opponents = view.seats
      .map((s, i) => ({ s, i }))
      .filter(({ s, i }) => i !== seat && (s.status === 'active' || s.status === 'allin'));
    const hole = me.holeCards.map(cardToInt);
    const variantId = view.config.variantId;
    const variant = getVariant(variantId);
    const omaha = variantId === 'omaha';
    // Hold'em and Omaha use the specialised simulator (with hand reading); other games the general one.
    const generic = variantId !== 'holdem' && variantId !== 'omaha';
    const { vpip, raised } = preflopActions(view);

    const check = (): PlayerAction => (legal.canCheck ? { type: 'check' } : { type: 'fold' });
    const call = (): PlayerAction => (legal.canCheck ? { type: 'check' } : { type: 'call' });
    const raiseTo = (target: number): PlayerAction => {
      if (!legal.canRaise) return call();
      let to = Math.round(target / view.config.smallBlind) * view.config.smallBlind;
      to = clamp(to, legal.minRaiseTo!, legal.maxRaiseTo!);
      // If most of the stack would go in anyway, just move all-in.
      const allIn = legal.maxRaiseTo!;
      if (to - me.betThisStreet > 0.6 * (me.stack + 0) && allIn <= me.betThisStreet + me.stack) to = allIn;
      return { type: 'raise', to };
    };
    /** Raise by a fraction of the pot (after calling). */
    const potRaise = (fraction: number) => raiseTo(legal.currentBet + (pot + toCall) * fraction);

    // ---------------- Preflop: starting-hand chart
    if (h.streetIndex === 0) {
      const pf = clamp(startPercentile(variantId, hole) + (random() - 0.5) * skill.noise, 0, 1);
      // Share of hands this personality plays at a full table; more when short-handed.
      const playFraction = clamp((1 - p.tightness) * 0.6 * (1 + (5 - opponents.length) * 0.25), 0.05, 0.9);
      const playable = 1 - playFraction;
      const raises = h.raisesThisStreet; // 1 = only the big blind so far
      const effStack = me.stack + me.betThisStreet;
      const committed = me.betThisStreet / Math.max(1, effStack);
      const bigBet = toCall > me.stack * 0.3 || toCall > 20 * bb;

      if (raises <= 1) {
        // Unraised pot: open-raise good hands, limp/check some, fold the rest.
        const openLine = clamp(playable + (1 - playable) * (0.55 - p.aggression * 0.35), 0, 0.99);
        if (pf >= openLine || (pf >= playable && random() < p.aggression * 0.3)) {
          return raiseTo(bb * (2.5 + random()) + bb * opponents.filter((o) => vpip.has(o.i)).length);
        }
        if (pf >= playable) return call();
        if (toCall <= bb * 0.5 && random() < (1 - p.tightness) * 0.5) return call();
        if (legal.canCheck) return check();
        if (random() < p.bluff * 0.15) return raiseTo(bb * 3);
        return { type: 'fold' };
      }

      if (raises === 2) {
        // Facing one raise: 3-bet the best hands, call good ones, fold the rest.
        const threeBet = 1 - (0.025 + 0.05 * p.aggression);
        if (pf >= threeBet) return raiseTo(legal.currentBet * 3);
        if (pf >= threeBet - 0.1 && random() < p.bluff * 0.25) return raiseTo(legal.currentBet * 3);
        const callLine = clamp(playable + 0.12 * (1 - p.stickiness * 0.6) + (bigBet ? 0.12 : 0), 0, 0.97);
        if (pf >= callLine || committed > 0.4) return call();
        return check();
      }

      // Facing a re-raise or more: only very strong hands continue.
      const shove = 0.985 - 0.015 * p.aggression;
      if (pf >= shove) return raiseTo(legal.currentBet * 2.5);
      const callLine = bigBet ? 0.955 - 0.02 * p.stickiness : 0.93 - 0.03 * p.stickiness;
      if (pf >= callLine || committed > 0.5) return call();
      return check();
    }

    // ---------------- Postflop: simulate the hand
    const floors = opponents.map(({ s, i }) => {
      if (!vpip.has(i)) return 0; // only in via blinds: any two cards
      let looseness = 0.35;
      if (skill.usesModel) looseness = tendencies(model, s.id).looseness;
      const base = clamp(1 - looseness - 0.1, 0, 0.8);
      return raised.has(i) ? clamp(base + 0.15, 0, 0.9) : base * 0.8;
    });
    // Hand reading: players who bet or called after the flop usually hold something.
    const postflopRole = postflopActions(view);
    const connect = opponents.map(({ s, i }) => {
      if (skill.readsBets === 0) return 0;
      const bluffy = skill.usesModel ? tendencies(model, s.id).bluffiness : 0.2;
      if (postflopRole.aggressors.has(i)) return skill.readsBets * clamp(1 - bluffy, 0.4, 0.95);
      if (postflopRole.callers.has(i)) return skill.readsBets * 0.6;
      return 0;
    });
    let equity = generic
      ? estimateGameEquity({
          variantId,
          mine: hole,
          board: h.board.map(cardToInt),
          opponents: opponents.map(({ s, i }, k) => ({
            known: s.holeCards.map(cardToInt), // Stud: their face-up cards (nothing hidden is ever visible)
            hidden: variantId === 'stud' ? me.holeCards.length - s.holeCards.length : variant.holeCards,
            floor: variantId === 'draw' ? drawFloor(view, i) : floors[k] * (variantId === 'stud' ? 0.6 : 1),
          })),
          dead: view.seats.flatMap((s, i) => (i !== seat && s.status === 'folded' ? s.holeCards.map(cardToInt) : [])),
          iterations: Math.ceil(skill.iterations / 4),
          random,
        })
      : estimateEquity({
      hole,
      board: h.board.map(cardToInt),
      opponentFloors: floors,
      opponentConnect: connect,
      // Omaha hands take ~60 evaluations each, so fewer samples keep bots quick.
      iterations: omaha ? Math.ceil(skill.iterations / 3) : skill.iterations,
      random,
      omaha,
    });
    equity = clamp(equity + (random() - 0.5) * skill.noise, 0, 1);

    // What the bot has learned about the players it is up against.
    let foldiness = 0.45;
    let bettorBluffs = 0.2;
    if (skill.usesModel) {
      const ts = opponents.filter((o) => o.s.status === 'active').map((o) => tendencies(model, o.s.id));
      if (ts.length) foldiness = ts.reduce((a, t) => a + t.foldToBet, 0) / ts.length;
      const agg = lastAggressor(view);
      if (agg !== null) bettorBluffs = tendencies(model, view.seats[agg].id).bluffiness;
    }
    const isRiver = h.streetIndex === variant.streets.length - 1;
    const n = opponents.length;
    // Equity needed to bet for value shrinks with fewer opponents.
    const valueLine = clamp(0.5 + 0.08 * (n - 1) - p.aggression * 0.12, 0.35, 0.85);

    if (toCall === 0) {
      if (equity >= valueLine && legal.canRaise) {
        const size = 0.4 + 0.4 * p.aggression + (equity > 0.8 ? 0.2 : 0);
        // Slow-play a monster sometimes, mostly passive types.
        if (equity > 0.85 && random() < (1 - p.aggression) * 0.4) return check();
        return potRaise(size);
      }
      const bluffChance = p.bluff * (0.5 + foldiness) * (n === 1 ? 1.3 : 0.6);
      if (legal.canRaise && random() < bluffChance) return potRaise(0.5 + 0.25 * random());
      return check();
    }

    // Facing a bet.
    let adjusted = equity;
    if (skill.usesModel) adjusted += (bettorBluffs - 0.2) * 0.15; // call wider vs known bluffers
    // Discipline: weaker bots weigh pot odds less precisely.
    const needed = potOdds * skill.discipline + 0.33 * (1 - skill.discipline);
    const margin = (0.5 - p.stickiness) * 0.12 + (isRiver ? 0.02 : 0);
    const raiseLine = clamp(0.72 - p.aggression * 0.15 + 0.05 * (n - 1), 0.55, 0.9);

    if (adjusted >= raiseLine && legal.canRaise && random() < 0.5 + p.aggression * 0.5) {
      return potRaise(0.6 + 0.4 * p.aggression);
    }
    if (adjusted >= needed + margin) return call();
    // Semi-bluff raise with some equity on earlier streets.
    if (!isRiver && legal.canRaise && equity > 0.3 && random() < p.bluff * 0.5 * foldiness * 2) {
      return potRaise(0.75);
    }
    return { type: 'fold' };
  },
};
