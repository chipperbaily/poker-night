/**
 * Betting structures decide how big a bet or raise may be.
 * The game engine asks the structure for limits; it never hard-codes them.
 */
export interface RaiseContext {
  bigBlind: number;
  streetIndex: number;
  /** Highest total bet on this street. */
  currentBet: number;
  /** Size of the last full bet/raise on this street (at least the big blind). */
  lastRaiseSize: number;
  /** Bets/raises made so far this street (the opening bet counts as one; the preflop blind counts as one). */
  raisesThisStreet: number;
  /** What this player has already put in on this street. */
  playerBet: number;
  playerStack: number;
  /** Total in all pots including every bet on this street. */
  potTotal: number;
  /** Fixed limit: street index where the big bet starts (default 2). */
  bigBetFromStreet?: number;
}

export interface RaiseLimits {
  /** Smallest legal "raise to" total, or null if raising is not allowed. */
  minTo: number | null;
  maxTo: number | null;
}

export interface BettingStructure {
  id: string;
  name: string;
  shortName: string;
  raiseLimits(ctx: RaiseContext): RaiseLimits;
}

function clampToStack(ctx: RaiseContext, minTo: number, maxTo: number): RaiseLimits {
  const allIn = ctx.playerBet + ctx.playerStack;
  if (allIn <= ctx.currentBet) return { minTo: null, maxTo: null }; // can only call (or call all-in)
  if (allIn < minTo) return { minTo: allIn, maxTo: allIn }; // short all-in raise
  return { minTo, maxTo: Math.min(maxTo, allIn) };
}

export const noLimit: BettingStructure = {
  id: 'no-limit',
  name: 'No Limit',
  shortName: 'NL',
  raiseLimits(ctx) {
    const minTo = ctx.currentBet + Math.max(ctx.lastRaiseSize, ctx.bigBlind);
    return clampToStack(ctx, minTo, Infinity);
  },
};

export const potLimit: BettingStructure = {
  id: 'pot-limit',
  name: 'Pot Limit',
  shortName: 'PL',
  raiseLimits(ctx) {
    const minTo = ctx.currentBet + Math.max(ctx.lastRaiseSize, ctx.bigBlind);
    const toCall = ctx.currentBet - ctx.playerBet;
    const maxTo = ctx.currentBet + ctx.potTotal + toCall;
    return clampToStack(ctx, minTo, Math.max(minTo, maxTo));
  },
};

/** Fixed limit: small bet = BB on the early streets, big bet = 2xBB after. Cap of 4 bets per street. */
export const fixedLimit: BettingStructure = {
  id: 'fixed-limit',
  name: 'Fixed Limit',
  shortName: 'FL',
  raiseLimits(ctx) {
    if (ctx.raisesThisStreet >= 4) return { minTo: null, maxTo: null };
    const size = ctx.streetIndex < (ctx.bigBetFromStreet ?? 2) ? ctx.bigBlind : ctx.bigBlind * 2;
    const to = ctx.currentBet + size;
    return clampToStack(ctx, to, to);
  },
};

const registry = new Map<string, BettingStructure>(
  [noLimit, potLimit, fixedLimit].map((s) => [s.id, s]),
);
export function getBettingStructure(id: string): BettingStructure {
  const s = registry.get(id);
  if (!s) throw new Error(`Unknown betting structure: ${id}`);
  return s;
}
export function listBettingStructures(): BettingStructure[] {
  return [...registry.values()];
}
