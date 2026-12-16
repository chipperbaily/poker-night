import { texasHoldem } from './holdem';
import { omaha } from './omaha';
import { omahaHiLo } from './omahaHiLo';
import { shortDeck } from './shortDeck';
import { sevenCardStud } from './stud';
import { fiveCardDraw } from './draw';
import { PokerVariant } from './types';

export * from './types';
export { omahaBestHand } from './omaha';
export { shortDeckBestHand, evaluateShort5, shortDeckOrder } from './shortDeck';

const registry = new Map<string, PokerVariant>([
  [texasHoldem.id, texasHoldem],
  [omaha.id, omaha],
  [omahaHiLo.id, omahaHiLo],
  [shortDeck.id, shortDeck],
  [sevenCardStud.id, sevenCardStud],
  [fiveCardDraw.id, fiveCardDraw],
]);

export function registerVariant(v: PokerVariant): void {
  registry.set(v.id, v);
}
export function getVariant(id: string): PokerVariant {
  const v = registry.get(id);
  if (!v) throw new Error(`Unknown variant: ${id}`);
  return v;
}
export function listVariants(): PokerVariant[] {
  return [...registry.values()];
}
