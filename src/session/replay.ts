/**
 * Rebuilds a finished hand step by step from its starting state, so it can
 * be replayed on the real table. The engine is deterministic: the same start
 * and the same actions give exactly the same hand.
 */
import { advance, applyAction, GameState, PlayerAction } from '../engine';
import type { HandRecord } from './session';

export interface ReplayStep {
  state: GameState;
  /** Index of the newest event in this state (the one to describe). */
  eventIndex: number;
}

/** Every table state the hand went through, or null if it can't be rebuilt (e.g. draw games, older saves). */
export function replaySteps(record: HandRecord): ReplayStep[] | null {
  const start = record.start;
  if (!start?.hand) return null;
  if (record.events.some((e) => e.kind === 'draw')) return null;
  const steps: ReplayStep[] = [];
  let s = start;
  const push = () => steps.push({ state: s, eventIndex: s.hand!.events.length - 1 });
  push();
  try {
    for (let i = start.hand.events.length; i < record.events.length; ) {
      const e = record.events[i];
      if (s.hand!.phase === 'street-end') {
        s = advance(s);
        push();
      } else if (e.kind === 'action') {
        const a: PlayerAction =
          e.action === 'bet' || e.action === 'raise' ? { type: 'raise', to: e.toTotal } : { type: e.action as 'fold' | 'check' | 'call' };
        s = applyAction(s, e.seat, a);
        push();
      } else {
        // Events the engine makes on its own (pots, showdown...) arrive with the step that caused them.
        return null;
      }
      i = s.hand!.events.length;
      if (s.hand!.phase === 'complete') break;
    }
    while (s.hand!.phase === 'street-end') {
      s = advance(s);
      push();
    }
  } catch {
    return null;
  }
  // Sanity check: the rebuilt hand must match what was recorded.
  return s.hand!.events.length === record.events.length ? steps : null;
}
