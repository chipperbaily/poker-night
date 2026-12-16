import { texasHoldem } from './holdem';
import { PokerVariant } from './types';

export * from './types';

const registry = new Map<string, PokerVariant>([[texasHoldem.id, texasHoldem]]);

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
