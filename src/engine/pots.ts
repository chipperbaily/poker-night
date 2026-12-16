export interface Pot {
  amount: number;
  eligible: number[];
}

/**
 * Split everyone's contributions into a main pot and side pots.
 * @param contributions chips each seat put in this hand
 * @param inHand whether each seat can still win (not folded)
 */
export function computePots(contributions: number[], inHand: boolean[]): Pot[] {
  const levels = [
    ...new Set(contributions.filter((c, i) => inHand[i] && c > 0)),
  ].sort((a, b) => a - b);
  const pots: Pot[] = [];
  let prev = 0;
  for (const level of levels) {
    let amount = 0;
    for (const c of contributions) amount += Math.min(c, level) - Math.min(c, prev);
    const eligible = contributions
      .map((c, i) => (inHand[i] && c >= level ? i : -1))
      .filter((i) => i >= 0);
    const last = pots[pots.length - 1];
    if (last && sameSet(last.eligible, eligible)) last.amount += amount;
    else pots.push({ amount, eligible });
    prev = level;
  }
  // Dead money from folded players above the top live level (should be rare after uncalled refunds).
  const total = contributions.reduce((a, b) => a + b, 0);
  const counted = pots.reduce((a, p) => a + p.amount, 0);
  if (total > counted && pots.length) pots[pots.length - 1].amount += total - counted;
  return pots;
}

function sameSet(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}
