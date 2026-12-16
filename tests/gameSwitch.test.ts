import { describe, expect, it } from 'vitest';
import { act, advanceHand, createSession, DEFAULT_SETTINGS, GameSession, HUMAN_SEAT, nextDealerSeat, nextHand, queueNextGame } from '../src/session';
import { getBotAction, getBotDraw } from '../src/bots';
import { applyDraw, getDrawTurn, getLegalActions, Rng } from '../src/engine';

const rng = new Rng(7);

async function playHand(s: GameSession): Promise<GameSession> {
  s = nextHand(s);
  let guard = 0;
  while (s.game.hand!.phase !== 'complete' && guard++ < 500) {
    if (s.game.hand!.phase === 'street-end') {
      s = advanceHand(s);
      continue;
    }
    const d = getDrawTurn(s.game);
    if (d) {
      const discard = d.seat === HUMAN_SEAT ? Array.from({ length: d.minDiscard }, (_, k) => k) : getBotDraw(s.game, () => rng.next());
      s = { ...s, game: applyDraw(s.game, d.seat, discard) };
      continue;
    }
    const l = getLegalActions(s.game)!;
    if (l.seat === HUMAN_SEAT) s = act(s, l.seat, l.canCheck ? { type: 'check' } : { type: 'call' });
    else s = act(s, l.seat, await getBotAction(s.game, s.model, () => rng.next()));
  }
  return s;
}

describe('switching games', () => {
  it('starts the game you pick on the next hand, with its usual betting', async () => {
    let s = createSession({ ...DEFAULT_SETTINGS, opponents: 3 }, 5);
    s = await playHand(s);
    expect(s.game.config.variantId).toBe('holdem');
    s = queueNextGame(s, 'omaha');
    s = await playHand(s);
    expect(s.game.config.variantId).toBe('omaha');
    expect(s.game.config.bettingId).toBe('pot-limit');
    expect(s.game.seats[HUMAN_SEAT].holeCards).toHaveLength(4);
    expect(s.nextGame).toBeUndefined();
    expect(s.history[s.history.length - 1].variantId).toBe('omaha');
    s = queueNextGame(s, 'stud');
    s = await playHand(s);
    expect(s.game.config.ante).toBeGreaterThan(0);
    s = queueNextGame(s, 'holdem');
    s = await playHand(s);
    expect(s.game.config.ante).toBe(0);
    expect(s.game.config.bettingId).toBe('no-limit');
  });

  it('rotates through the mix each orbit', async () => {
    let s = createSession({ ...DEFAULT_SETTINGS, opponents: 2, gameSwitch: 'rotate', mixGames: ['holdem', 'draw', 'stud'] }, 11);
    const seen: string[] = [];
    for (let i = 0; i < 9; i++) {
      s = await playHand(s);
      seen.push(s.game.config.variantId);
    }
    expect(new Set(seen)).toEqual(new Set(['holdem', 'draw', 'stud']));
  });

  it("lets the dealer call the game in dealer's choice", async () => {
    let s = createSession({ ...DEFAULT_SETTINGS, opponents: 4, gameSwitch: 'dealer' }, 3);
    const seen = new Set<string>();
    for (let i = 0; i < 12; i++) {
      const humanDeals = s.game.handsPlayed > 0 && nextDealerSeat(s.game) === HUMAN_SEAT;
      const before = s.game.config.variantId;
      s = await playHand(s);
      if (humanDeals) expect(s.game.config.variantId).toBe(before);
      seen.add(s.game.config.variantId);
    }
    expect(seen.size).toBeGreaterThan(1);
  });
});
