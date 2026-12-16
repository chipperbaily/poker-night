import { describe, expect, it } from 'vitest';
import { advanceAll, applyAction, createGame, GameState, Rng, startHand, totalChips, setSeat } from '../src/engine';
import { BotMeta, Difficulty, emptyModel, estimateEquity, getBotAction, observeHand, PERSONALITIES, registerStrategy } from '../src/bots';
import { cardToInt, parseCards } from '../src/engine';

function botGame(levels: Difficulty[], seed = 1): GameState {
  return createGame(
    { variantId: 'holdem', bettingId: 'no-limit', smallBlind: 5, bigBlind: 10, ante: 0, startingStack: 1000 },
    levels.map((d, i) => ({
      id: `b${i}`, name: `Bot${i}`, isHuman: false,
      meta: { strategyId: 'heuristic', personalityId: PERSONALITIES[i % PERSONALITIES.length].id, difficulty: d } satisfies BotMeta,
    })),
    seed,
  );
}

async function playHands(s: GameState, hands: number, rng: Rng) {
  let model = emptyModel();
  const rand = () => rng.next();
  for (let k = 0; k < hands; k++) {
    // Rebuy busted bots so the table keeps going.
    s.seats.forEach((p, i) => { if (p.stack === 0) s = setSeat(s, i, { id: p.id, name: p.name, isHuman: false, meta: p.meta }); });
    s = advanceAll(startHand(s));
    while (s.hand!.phase === 'betting') {
      const a = await getBotAction(s, model, rand);
      s = advanceAll(applyAction(s, s.hand!.toAct!, a));
    }
    model = observeHand(model, s.seats.map((p) => p.id), s.hand!.events, s.hand!.result);
  }
  return { s, model };
}

describe('equity', () => {
  it('AA vs one random hand is about 85%', () => {
    const rng = new Rng(3);
    const e = estimateEquity({ hole: parseCards('Ac Ad').map(cardToInt), board: [], opponentFloors: [0], iterations: 4000, random: () => rng.next() });
    expect(e).toBeGreaterThan(0.81);
    expect(e).toBeLessThan(0.89);
  });
  it('made nut flush on river is near 100%', () => {
    const rng = new Rng(3);
    const e = estimateEquity({ hole: parseCards('Ah Kh').map(cardToInt), board: parseCards('2h 7h 9h Tc 3d').map(cardToInt), opponentFloors: [0, 0], iterations: 2000, random: () => rng.next() });
    expect(e).toBeGreaterThan(0.95);
  });
});

describe('bots', () => {
  it('play 300 hands at a 6-bot table without errors', async () => {
    const rng = new Rng(11);
    const { s, model } = await playHands(botGame(['easy', 'medium', 'hard', 'easy', 'medium', 'hard']), 300, rng);
    expect(s.handsPlayed).toBe(300);
    expect(Object.keys(model.players)).toHaveLength(6);
    expect(totalChips(s)).toBeGreaterThan(0);
  }, 60000);

  it('a broken strategy falls back to a safe action', async () => {
    registerStrategy({ id: 'broken', name: 'Broken', decide: () => { throw new Error('boom'); } });
    let s = botGame(['easy', 'easy']);
    s.seats[0].meta = { strategyId: 'broken', personalityId: 'rock', difficulty: 'easy' };
    s = startHand(s);
    const a = await getBotAction(s, emptyModel());
    expect(a.type).toBe('fold');
  });

  it('bots never receive opponents hole cards', async () => {
    let seen: GameState | null = null;
    registerStrategy({ id: 'spy', name: 'Spy', decide: (ctx) => { seen = ctx.view; return { type: 'fold' }; } });
    let s = botGame(['easy', 'easy', 'easy']);
    s.seats[0].meta = { strategyId: 'spy', personalityId: 'rock', difficulty: 'easy' };
    s = startHand(s);
    await getBotAction(s, emptyModel());
    expect(seen!.seats[1].holeCards).toHaveLength(0);
    expect(seen!.seats[2].holeCards).toHaveLength(0);
    expect(seen!.hand!.deck).toHaveLength(0);
  });
});
