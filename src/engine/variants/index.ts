import { texasHoldem } from './holdem';
import { omaha } from './omaha';
import { PokerVariant } from './types';

export * from './types';
export { omahaBestHand } from './omaha';

const registry = new Map<string, PokerVariant>([
  [texasHoldem.id, texasHoldem],
  [omaha.id, omaha],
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
