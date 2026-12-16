// Duplicate heads-up test: Hard vs Easy (same personality), every deal played twice with the seats swapped,
// so card luck cancels out. npx tsx scripts/duplicate.ts 1000 big-o [pass-trash ...]
import { advanceAll, applyAction, applyDraw, createGame, GameState, getDrawTurn, getVariant, Rng, startHand } from '../src/engine';
import { BotMeta, Difficulty, emptyModel, getBotAction, getBotDraw, observeHand, OpponentModel, tendencies } from '../src/bots';
import { USUAL_BETTING } from '../src/session/settings';

function table(variantId: string, order: Difficulty[], seed: number, personality: string): GameState {
  return createGame(
    { variantId, bettingId: USUAL_BETTING[variantId] ?? 'no-limit', smallBlind: 5, bigBlind: 10, ante: getVariant(variantId).forcedBets === 'bring-in' ? 1 : 0, startingStack: 1000 },
    order.map((d, i) => ({ id: `${d}`, name: `${d}-${i}`, isHuman: false, meta: { strategyId: 'heuristic', personalityId: personality, difficulty: d } as BotMeta })),
    seed,
  );
}

async function play(s: GameState, model: OpponentModel, rng: Rng): Promise<[GameState, OpponentModel]> {
  s.seats.forEach((p) => { p.stack = 1000; });
  s = advanceAll(startHand(s));
  while (s.hand!.phase === 'betting' || s.hand!.phase === 'draw') {
    const d = getDrawTurn(s);
    s = advanceAll(d ? applyDraw(s, d.seat, getBotDraw(s, () => rng.next())) : applyAction(s, s.hand!.toAct!, await getBotAction(s, model, () => rng.next())));
  }
  return [s, observeHand(model, s.seats.map((p) => p.id), s.hand!.events, s.hand!.result)];
}

export async function duplicate(variantId: string, hands: number, seed = 1, personality = 'professor'): Promise<number> {
  let a = table(variantId, ['hard', 'easy'], seed, personality);
  let b = table(variantId, ['easy', 'hard'], seed, personality);
  let ma = emptyModel(), mb = emptyModel();
  const ra = new Rng(seed * 7 + 1), rb = new Rng(seed * 7 + 1);
  let hardNet = 0;
  for (let k = 0; k < hands; k++) {
    [a, ma] = await play(a, ma, ra);
    [b, mb] = await play(b, mb, rb);
    hardNet += a.hand!.result!.netChange[0] + b.hand!.result!.netChange[1];
  }
  if (process.env.V) for (const id of ['hard', 'easy']) {
    const t = tendencies(ma, id);
    console.log(`  ${id}: vpip ${(t.looseness * 100).toFixed(0)}% agg ${(t.aggression * 100).toFixed(0)}% foldToBet ${(t.foldToBet * 100).toFixed(0)}% bluff ${(t.bluffiness * 100).toFixed(0)}%`);
  }
  return (hardNet / 10 / (2 * hands)) * 100; // Hard's bb/100
}

const H = Number(process.argv[2] ?? 1000);
const games = process.argv.slice(3);
const seeds = Number(process.env.SEEDS ?? 3);
for (const g of games.length ? games : ['pineapple', 'crazy-pineapple', 'big-o', 'razz', 'deuce-seven', 'badugi', 'pass-trash']) {
  const r: number[] = [];
  for (let s = 1; s <= seeds; s++) r.push(await duplicate(g, H, s, process.env.P ?? 'professor'));
  console.log(g.padEnd(16), r.map((x) => x.toFixed(1).padStart(7)).join(' '), ' avg', (r.reduce((x, y) => x + y, 0) / r.length).toFixed(1));
}
