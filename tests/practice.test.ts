import { describe, expect, it } from 'vitest';
import { answerSpot, buildSpot, dailySpot, HUMAN_SEAT, SPOTS } from '../src/session';
import { getCoachAdvice } from '../src/bots';
import { getLegalActions, getPlayerView } from '../src/engine';

const EXPECTED: Record<string, string[]> = {
  aces: ['raise', 'bet'], 'junk-vs-raise': ['fold'], 'value-bet': ['bet'], 'flush-draw': ['call', 'raise'],
  gutshot: ['fold'], 'set-wet': ['raise', 'call'], 'river-overbet': ['fold'], 'nut-river': ['bet'],
};

describe('practice spots', () => {
  for (const spot of SPOTS) {
    it(`${spot.id}: reaches your decision and the coach agrees with the lesson`, () => {
      const s = buildSpot(spot);
      const l = getLegalActions(s.game)!;
      expect(l.seat).toBe(HUMAN_SEAT);
      expect(s.game.hand!.streetIndex).toBe(spot.street);
      expect(s.game.hand!.board).toHaveLength([0, 3, 4, 5][spot.street]);
      if (spot.bet > 0) expect(l.callAmount).toBeGreaterThan(0);
      const a = getCoachAdvice(getPlayerView(s.game, HUMAN_SEAT), HUMAN_SEAT, l, s.model);
      expect(EXPECTED[spot.id]).toContain(a.move);
    });
  }

  it('plays the hand out after you answer', () => {
    const s = buildSpot(SPOTS.find((x) => x.id === 'flush-draw')!);
    const r = answerSpot(s, { type: 'call' });
    expect(r.verdict).toBe('good');
    expect(r.finished.hand!.phase).toBe('complete');
    expect(r.finished.hand!.board).toHaveLength(5);
  });

  it('gives everyone the same daily challenge, and a new one each day', () => {
    expect(dailySpot('2026-12-16')).toEqual(dailySpot('2026-12-16'));
    expect(dailySpot('2026-12-16').mine).not.toEqual(dailySpot('2026-12-17').mine);
    for (const day of ['2026-01-01', '2026-06-15', '2026-12-31']) {
      const s = buildSpot(dailySpot(day));
      expect(getLegalActions(s.game)?.seat).toBe(HUMAN_SEAT);
    }
  });
});
