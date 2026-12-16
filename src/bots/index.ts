import { cardToInt, getDrawTurn, getPlayerView, GameState, PlayerAction, getLegalActions, wildRuleFor } from '../engine';
import { chooseDiscards } from './games';
import { heuristicBot } from './heuristicBot';
import { OpponentModel } from './opponentModel';
import { BotMeta, BotStrategy } from './types';

export * from './types';
export * from './personalities';
export * from './opponentModel';
export { estimateEquity } from './equity';
export { chooseDiscards, estimateGameEquity, startPercentile, scorerFor } from './games';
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

/** Five Card Draw: which of its cards (indexes) the bot in the drawing seat throws away. */
export function getBotDraw(state: GameState, random: () => number = Math.random): number[] {
  const turn = getDrawTurn(state);
  if (!turn) throw new Error('No draw expected');
  const cards = getPlayerView(state, turn.seat).seats[turn.seat].holeCards.map(cardToInt);
  try {
    return chooseDiscards(cards, random, wildRuleFor(state.config, state.hand)).slice(0, turn.maxDiscard);
  } catch {
    return [];
  }
}
export { getCoachAdvice, reviewDecision, LEAKS } from './coach';
export type { CoachAdvice, CoachMove, DecisionReview, Verdict } from './coach';
export { CAST, getCharacter } from './cast';
export type { Character } from './cast';
export { CUES, getCue, habitsOf, handStrength, pickTell } from './tells';
export type { Cue, Strength } from './tells';
