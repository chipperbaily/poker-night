import { describe, expect, it } from 'vitest';
import {
  advanceAll,
  applyAction,
  canStartHand,
  cardToInt,
  createGame,
  fullDeck,
  getLegalActions,
  HandCategory,
  omahaBestHand,
  omahaFastScore,
  parseCard,
  Rng,
  shuffle,
  startHand,
} from '../src/engine';
import { emptyModel, getBotAction, omahaPercentile } from '../src/bots';
import { readHand } from '../src/lingo';

const cards = (s: string) => s.split(' ').map(parseCard);

describe('Omaha hand rules', () => {
  it('needs two hole cards for a flush', () => {
    // Four hearts on board, only one heart in hand: no flush.
    const h = omahaBestHand(cards('Ah Kc Qd Js'), cards('2h 5h 8h 9h Tc'));
    expect(h.category).not.toBe(HandCategory.Flush);
    // Two hearts in hand: flush.
    const f = omahaBestHand(cards('Ah 3h Qd Js'), cards('2h 5h 8h 9c Tc'));
    expect(f.category).toBe(HandCategory.Flush);
  });

  it('cannot play the board', () => {
    // Board is a straight, but you must use two hole cards.
    const h = omahaBestHand(cards('2c 2d 3s 3h'), cards('9h Tc Jd Qs Kh'));
    expect(h.category).toBe(HandCategory.OnePair);
  });

  it('fast scorer agrees with the reference', () => {
    const rng = new Rng(7);
    for (let n = 0; n < 200; n++) {
      const d = shuffle(fullDeck(), rng);
      const hole = d.slice(0, 4);
      const board = d.slice(4, 9);
      expect(omahaFastScore(hole.map(cardToInt), board.map(cardToInt))).toBe(omahaBestHand(hole, board).score);
    }
  });

  it('ranks strong starting hands above weak ones', () => {
    const aakk = omahaPercentile(cards('As Ah Ks Kh').map(cardToInt));
    const junk = omahaPercentile(cards('2c 7d 9s 3h').map(cardToInt));
    expect(aakk).toBeGreaterThan(0.95);
    expect(junk).toBeLessThan(0.3);
  });

  it('reads an Omaha hand in plain words', () => {
    expect(readHand(cards('As Ah Ks Kh'), [], 'omaha').made).toMatch(/pair of Aces/i);
    const r = readHand(cards('Ah 3h Qd Js'), cards('2h 5h 9c'), 'omaha');
    expect(r.draws.join(' ')).toMatch(/Flush draw/);
  });

  it('plays full pot-limit hands with bots', async () => {
    let s = createGame(
      { variantId: 'omaha', bettingId: 'pot-limit', smallBlind: 5, bigBlind: 10, ante: 0, startingStack: 1000 },
      Array.from({ length: 4 }, (_, i) => ({ id: `b${i}`, name: `Bot ${i}`, isHuman: false, meta: { strategyId: 'heuristic', personalityId: 'professor', difficulty: 'medium' } })),
      3,
    );
    const rng = new Rng(3);
    for (let k = 0; k < 15 && canStartHand(s); k++) {
      s = advanceAll(startHand(s));
      expect(s.seats.filter((p) => p.status !== 'out').every((p) => p.holeCards.length === 4)).toBe(true);
      if (s.seats.filter((p) => p.status !== 'out').length < 2) break;
      while (s.hand!.phase === 'betting') {
        const seat = s.hand!.toAct!;
        expect(getLegalActions(s)).toBeTruthy();
        s = advanceAll(applyAction(s, seat, await getBotAction(s, emptyModel(), () => rng.next())));
      }
      expect(s.seats.reduce((a, p) => a + p.stack, 0)).toBe(4000);
    }
  });
});
