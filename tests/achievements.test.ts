import { describe, expect, it } from 'vitest';
import { HandCategory } from '../src/engine';
import { checkAchievements, emptyProfile, HandFacts, TABLES, tableLevel, tableUnlocked } from '../src/session';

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

  it('opens every table and labels who it suits', () => {
    const p = emptyProfile();
    expect(TABLES.every((t) => tableUnlocked(t, p))).toBe(true);
    expect(tableLevel(TABLES.find((t) => t.id === 'kitchen')!)).toBe('For everyone');
    expect(tableLevel(TABLES.find((t) => t.id === 'legends')!)).toBe('For masters');
  });
});
