/**
 * The built-in bot. Decisions combine:
 *  - hand strength (preflop chart, or Monte Carlo equity after the flop)
 *  - pot odds
 *  - personality (tightness, aggression, bluffing, stickiness)
 *  - on harder levels, what it has learned about each opponent
 * It only ever sees the public view of the game.
 */
import { cardToInt, GameState, getVariant, PlayerAction, wildRuleFor } from '../engine';
import { liveOpponents, preflopActions, seatEquity } from './handStrength';
import { tendencies } from './opponentModel';
import { getPersonality } from './personalities';
import { startPercentile } from './games';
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
  /** Hard only: adjusts to each player's habits (steals vs tight players, value-bets
   *  stations bigger, bluffs only where folds are likely, respects passive players' raises). */
  exploits?: boolean;
}

export const SKILLS: Record<Difficulty, Skill> = {
  easy: { iterations: 150, noise: 0.22, usesModel: false, discipline: 0.4, readsBets: 0 },
  medium: { iterations: 500, noise: 0.08, usesModel: false, discipline: 0.8, readsBets: 0.7 },
  hard: { iterations: 1500, noise: 0.02, usesModel: true, discipline: 1, readsBets: 1, exploits: true },
};

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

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
    const opponents = liveOpponents(view, seat);
    const hole = me.holeCards.map(cardToInt);
    const variantId = view.config.variantId;
    const variant = getVariant(variantId);
    const { vpip, raised } = preflopActions(view);
    // Hard bots: what it has learned about each live opponent (weighted by how much it has seen).
    const reads = skill.exploits ? opponents.map((o) => ({ i: o.i, t: tendencies(model, o.s.id) })) : [];
    const readOf = (i: number | null) => (i === null ? undefined : reads.find((r) => r.i === i)?.t);
    // Average lean of the table: >0 means they fold more than usual, <0 means they call too much.
    const foldLean = reads.length ? reads.reduce((a, r) => a + (r.t.foldToBet - 0.45) * r.t.confidence, 0) / reads.length : 0;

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
      const pf = clamp(startPercentile(variantId, hole, wildRuleFor(view.config, view.hand)) + (random() - 0.5) * skill.noise, 0, 1);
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
        // Hard: steal more often when the players left to act are tight, less when they defend a lot.
        const stealBoost = reads.length ? reads.reduce((a, r) => a + (0.3 - r.t.looseness) * r.t.confidence, 0) / reads.length : 0;
        const stealLine = clamp(playable - stealBoost * 0.6, 0.2, 0.99);
        if (skill.exploits && pf >= stealLine && pf < playable && random() < 0.5 + p.aggression * 0.3) return raiseTo(bb * 2.5);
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
        // Hard: a loose raiser has a wider range, so re-raise and call wider; respect a tight one.
        const opener = readOf(lastAggressor(view));
        const widen = opener ? (opener.looseness - 0.3) * 0.25 * opener.confidence : 0;
        const threeBet = 1 - (0.025 + 0.05 * p.aggression) - clamp(widen, -0.02, 0.06);
        if (pf >= threeBet) return raiseTo(legal.currentBet * 3);
        if (pf >= threeBet - 0.1 && random() < p.bluff * 0.25) return raiseTo(legal.currentBet * 3);
        const callLine = clamp(playable + 0.12 * (1 - p.stickiness * 0.6) + (bigBet ? 0.12 : 0) - widen, 0, 0.97);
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
    let equity = seatEquity(view, seat, model, skill, random);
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
        let size = 0.4 + 0.4 * p.aggression + (equity > 0.8 ? 0.2 : 0);
        // Hard: bet bigger for value into players who call too much, smaller into ones who fold.
        if (skill.exploits) size = clamp(size - foldLean * 1.2, 0.33, 1.25);
        // Slow-play a monster sometimes, mostly passive types.
        if (equity > 0.85 && random() < (1 - p.aggression) * 0.4) return check();
        return potRaise(size);
      }
      if (skill.exploits && legal.canRaise) {
        // Hard: a bluff of size s (fraction of pot) pays when they fold more than s/(1+s) of the time.
        // Bluff that much more often (balanced base rate, scaled by the edge); against calling stations, hardly ever.
        const sizeB = 0.5 + 0.25 * random();
        const breakEven = sizeB / (1 + sizeB);
        const foldsAll = n === 1 ? foldiness : foldiness ** Math.min(n, 3);
        const edge = foldsAll - breakEven;
        // Balanced base: about one bluff for every two value bets, nudged by personality.
        const base = (0.12 + p.bluff * 0.5) * (isRiver ? 0.8 : 1) * (n === 1 ? 1 : 0.5);
        const chance = clamp(base * (1 + edge * 4), 0.01, 0.6) * (equity < 0.15 && !isRiver ? 0.6 : 1);
        if (random() < chance) return potRaise(sizeB);
        return check();
      }
      const bluffChance = p.bluff * (0.5 + foldiness) * (n === 1 ? 1.3 : 0.6);
      if (legal.canRaise && random() < bluffChance) return potRaise(0.5 + 0.25 * random());
      return check();
    }

    // Facing a bet.
    let adjusted = equity;
    if (skill.usesModel) adjusted += (bettorBluffs - 0.2) * 0.15; // call wider vs known bluffers
    if (skill.exploits) {
      // Hard: a habitually aggressive bettor bets lighter (call wider); a passive one rarely bluffs.
      const bettor = readOf(lastAggressor(view));
      if (bettor) adjusted += (bettor.aggression - 0.45) * 0.18 * bettor.confidence;
    }
    // Discipline: weaker bots weigh pot odds less precisely.
    let needed = potOdds * skill.discipline + 0.33 * (1 - skill.discipline);
    // Triple-draw lowball: a draw that calls now must keep paying on the streets to come.
    if (variant.lowball && variant.streets.some((st) => st.draw)) needed += 0.04 * (variant.streets.length - 1 - h.streetIndex) * skill.discipline;
    const margin = (0.5 - p.stickiness) * 0.12 + (isRiver ? 0.02 : 0);
    const raiseLine = clamp(0.72 - p.aggression * 0.15 + 0.05 * (n - 1), 0.55, 0.9);

    if (adjusted >= raiseLine && legal.canRaise && random() < 0.5 + p.aggression * 0.5) {
      return potRaise(0.6 + 0.4 * p.aggression);
    }
    if (adjusted >= needed + margin) return call();
    // Semi-bluff raise with some equity on earlier streets.
    if (!isRiver && legal.canRaise && equity > 0.3 && random() < p.bluff * 0.5 * foldiness * 2 * (skill.exploits ? clamp(1 + foldLean * 3, 0.3, 1.8) : 1)) {
      return potRaise(0.75);
    }
    return { type: 'fold' };
  },
};
