// Bot sanity simulation: npx tsx scripts/sim.ts
import { advanceAll, applyAction, applyDraw, createGame, GameState, getDrawTurn, getVariant, Rng, startHand } from '../src/engine';
import { BotMeta, Difficulty, emptyModel, getBotAction, getBotDraw, observeHand, tendencies } from '../src/bots';

async function run(spec: [string, Difficulty][], hands: number, seed: number, variantId = 'holdem', bettingId = 'no-limit') {
  let s: GameState = createGame(
    { variantId, bettingId, smallBlind: 5, bigBlind: 10, ante: getVariant(variantId).forcedBets === 'bring-in' ? 1 : 0, startingStack: 1000 },
    spec.map(([p, d], i) => ({ id: `${p}-${d}-${i}`, name: `${p}/${d}`, isHuman: false, meta: { strategyId: 'heuristic', personalityId: p, difficulty: d } as BotMeta })),
    seed,
  );
  const rng = new Rng(seed);
  let model = emptyModel();
  const net = spec.map(() => 0);
  for (let k = 0; k < hands; k++) {
    s.seats.forEach((p) => { p.stack = 1000; }); // reset stacks each hand: measure win rate per hand
    s = advanceAll(startHand(s));
    while (s.hand!.phase === 'betting' || s.hand!.phase === 'draw') {
      const d = getDrawTurn(s);
      s = advanceAll(d ? applyDraw(s, d.seat, getBotDraw(s, () => rng.next())) : applyAction(s, s.hand!.toAct!, await getBotAction(s, model, () => rng.next())));
    }
    s.hand!.result!.netChange.forEach((c, i) => (net[i] += c));
    model = observeHand(model, s.seats.map((p) => p.id), s.hand!.events, s.hand!.result);
  }
  for (let i = 0; i < spec.length; i++) {
    const t = tendencies(model, s.seats[i].id);
    console.log(`${s.seats[i].name.padEnd(18)} bb/100=${((net[i] / 10 / hands) * 100).toFixed(1).padStart(7)}  vpip=${(t.looseness * 100).toFixed(0)}% agg=${(t.aggression * 100).toFixed(0)}% foldToBet=${(t.foldToBet * 100).toFixed(0)}%`);
  }
  console.log();
}

const H = Number(process.argv[2] ?? 3000);
// npx tsx scripts/sim.ts 500 omaha pot-limit   (any game id and betting structure)
if (process.argv[3]) {
  const [v, b = 'no-limit'] = process.argv.slice(3);
  console.log(v, b);
  await run([['professor', 'hard'], ['professor', 'easy']], H, 1, v, b);
  await run([['shark', 'hard'], ['station', 'medium'], ['maniac', 'medium'], ['rock', 'easy'], ['gambler', 'easy'], ['professor', 'medium']], H, 2, v, b);
  process.exit(0);
}
await run([['professor', 'hard'], ['professor', 'easy']], H, 1);
await run([['shark', 'hard'], ['station', 'medium'], ['maniac', 'medium'], ['rock', 'easy'], ['gambler', 'easy'], ['professor', 'medium']], H, 2);
await run([['shark', 'hard'], ['shark', 'medium'], ['shark', 'easy']], H, 3);
