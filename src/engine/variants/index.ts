import { texasHoldem } from './holdem';
import { omaha } from './omaha';
import { omahaHiLo } from './omahaHiLo';
import { shortDeck } from './shortDeck';
import { sevenCardStud } from './stud';
import { fiveCardDraw } from './draw';
import { pineapple, crazyPineapple } from './pineapple';
import { bigO } from './bigO';
import { razz } from './razz';
import { deuceSeven } from './deuceSeven';
import { badugi } from './badugi';
import { passTheTrash } from './passTrash';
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
  [pineapple.id, pineapple],
  [crazyPineapple.id, crazyPineapple],
  [bigO.id, bigO],
  [razz.id, razz],
  [deuceSeven.id, deuceSeven],
  [badugi.id, badugi],
  [passTheTrash.id, passTheTrash],
]);

export function registerVariant(v: PokerVariant): void {
  registry.set(v.id, v);
}
export function getVariant(id: string): PokerVariant {
  const v = registry.get(id);
  if (!v) throw new Error(`Unknown variant: ${id}`);
  return v;
}
/** Every game, in the order it was registered. */
export function listVariants(): PokerVariant[] {
  return [...registry.values()];
}
/** The games split into the classic casino games and the "fun variations". */
export function groupVariants(): { classic: PokerVariant[]; fun: PokerVariant[] } {
  const all = listVariants();
  return { classic: all.filter((v) => !v.fun), fun: all.filter((v) => v.fun) };
}
