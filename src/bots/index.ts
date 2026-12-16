import { cardToInt, getDrawTurn, getPlayerView, GameState, getVariant, PlayerAction, getLegalActions, wildRuleFor } from '../engine';
import { drawDiscards, pickExactly } from './games';
import { drawsLeft } from './handStrength';
export { drawsLeft };
import { heuristicBot } from './heuristicBot';
import { OpponentModel } from './opponentModel';
import { BotMeta, BotStrategy } from './types';

export * from './types';
export * from './personalities';
export * from './opponentModel';
export { estimateEquity } from './equity';
export { chooseDiscards, drawDiscards, pickExactly, estimateGameEquity, startPercentile, scorerFor } from './games';
export { preflopPercentile, omahaPercentile, startingPercentile } from './preflop';

const strategies = new Map<string, BotStrategy>([[heuristicBot.id, heuristicBot]]);

/** Plug in another strategy, e.g. an LLM-backed bot. */
export function registerStrategy(s: BotStrategy): void {
  strategies.set(s.id, s);
}
export function getStrategy(id: string): BotStrategy {
  return strategies.get(id) ?? heuristicBot;
}

/**
 * Ask the bot in the seat to act. The bot gets ONLY its own player view.
 * Any illegal or failed answer falls back to a safe check/fold so a buggy
 * strategy can never break the game.
 */
export async function getBotAction(
  state: GameState,
  model: OpponentModel,
  random: () => number = Math.random,
): Promise<PlayerAction> {
  const legal = getLegalActions(state);
  if (!legal) throw new Error('No action expected');
  const seat = legal.seat;
  const meta = state.seats[seat].meta as BotMeta | undefined;
  const safe: PlayerAction = legal.canCheck ? { type: 'check' } : { type: 'fold' };
  if (!meta) return safe;
  try {
    const action = await getStrategy(meta.strategyId).decide({
      view: getPlayerView(state, seat),
      seat,
      legal,
      meta,
      model,
      random,
    });
    return isLegal(action, legal) ? action : safe;
  } catch (err) {
    console.error('Bot error, folding safely', err);
    return safe;
  }
}

function isLegal(a: PlayerAction, l: NonNullable<ReturnType<typeof getLegalActions>>): boolean {
  switch (a.type) {
    case 'fold': return true;
    case 'check': return l.canCheck;
    case 'call': return l.canCall;
    case 'raise': return l.canRaise && a.to >= l.minRaiseTo! && a.to <= l.maxRaiseTo!;
  }
}

/**
 * The bot whose turn it is to pick cards: which of its cards (indexes) it swaps
 * (draw games), throws away (Pineapple) or passes (Pass the Trash). Uses only its own view.
 */
export function getBotDraw(state: GameState, random: () => number = Math.random): number[] {
  const turn = getDrawTurn(state);
  if (!turn) throw new Error('No draw expected');
  return suggestDraw(getPlayerView(state, turn.seat), turn.seat, random);
}

/** What a sensible player in `seat` would pick now (bots, and the coach's hint). `view` must be that seat's view. */
export function suggestDraw(view: GameState, seat: number, random: () => number = Math.random): number[] {
  const turn = getDrawTurn(view);
  if (!turn || turn.seat !== seat) return [];
  const cards = view.seats[seat].holeCards.map(cardToInt);
  const fallback = Array.from({ length: turn.minDiscard }, (_, k) => k);
  try {
    const id = view.config.variantId;
    if (turn.mode !== 'draw') {
      const pick = pickExactly(id, turn.mode, cards, view.hand!.board.map(cardToInt), turn.minDiscard, random);
      return pick.length === turn.minDiscard ? pick : fallback;
    }
    const left = drawsLeft(view, getVariant(id), seat);
    return drawDiscards(id, cards, Math.max(1, left), random, wildRuleFor(view.config, view.hand)).slice(0, turn.maxDiscard);
  } catch {
    return fallback;
  }
}
export { getCoachAdvice, reviewDecision, LEAKS } from './coach';
export type { CoachAdvice, CoachMove, DecisionReview, Verdict } from './coach';
export { CAST, getCharacter } from './cast';
export type { Character } from './cast';
export { CUES, getCue, habitsOf, handStrength, pickTell } from './tells';
export type { Cue, Strength } from './tells';
