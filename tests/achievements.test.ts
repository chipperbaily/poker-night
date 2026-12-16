import { describe, expect, it } from 'vitest';
import { HandCategory } from '../src/engine';
import { checkAchievements, emptyProfile, HandFacts, TABLES, tableUnlocked } from '../src/session';

const facts = (over: Partial<HandFacts> = {}): HandFacts => ({
  won: 0, net: 0, bigBlind: 10, showdownWin: null, royal: false, bluffWin: false, stack: 1000, startingStack: 1000,
  allHard: false, variantId: 'holdem', tournamentWon: false, ...over,
});

describe('achievements', () => {
  it('awards each achievement once', () => {
    const p = emptyProfile();
    p.handsWon = 1;
    const first = checkAchievements(p, facts({ won: 600, net: 300, showdownWin: HandCategory.Flush }));
    expect(first.map((a) => a.id).sort()).toEqual(['big-pot', 'first-pot', 'flush']);
    expect(checkAchievements(p, facts({ won: 600, showdownWin: HandCategory.Flush }))).toHaveLength(0);
  });

  it('needs a win in every game for Card Shark', () => {
    const p = emptyProfile();
    for (const v of ['holdem', 'short-deck', 'omaha', 'omaha-hilo', 'stud']) p.byGame[v] = { hands: 1, won: 1, net: 5 };
    expect(checkAchievements(p, null).some((a) => a.id === 'all-games')).toBe(false);
    p.byGame.draw = { hands: 3, won: 1, net: -5 };
    expect(checkAchievements(p, null).some((a) => a.id === 'all-games')).toBe(true);
  });

  it('unlocks tables by best-ever rating', () => {
    const p = emptyProfile();
    const open = () => TABLES.filter((t) => tableUnlocked(t, p)).map((t) => t.id);
    expect(open()).toEqual(['kitchen', 'card-room']);
    p.peakRating = 1260;
    p.rating = 900; // a bad run doesn't lock you out again
    expect(open()).toContain('shark-tank');
    expect(open()).not.toContain('legends');
  });
});
