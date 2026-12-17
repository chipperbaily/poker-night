/**
 * Your ranked bankroll for the week, kept in this browser: the chips you carry
 * from one ranked game to the next, and how many times you've rebought. Every
 * Monday (00:00 UTC) it starts again at $1,000 with no rebuys.
 */
import { RANKED_STACK, weekKey } from '../session/ranked';

const KEY = 'holdem.rankedBank';

export interface RankedBankroll {
  week: string;
  stack: number;
  rebuys: number;
}

export function loadBankroll(now = Date.now(), storage: Storage = window.localStorage): RankedBankroll {
  const week = weekKey(now);
  try {
    const b = JSON.parse(storage.getItem(KEY) ?? 'null') as RankedBankroll | null;
    if (b && b.week === week && Number.isFinite(b.stack) && Number.isFinite(b.rebuys)) return b;
  } catch {
    // Fall through to a fresh week.
  }
  return { week, stack: RANKED_STACK, rebuys: 0 };
}

export function saveBankroll(b: RankedBankroll, storage: Storage = window.localStorage): void {
  storage.setItem(KEY, JSON.stringify(b));
}
