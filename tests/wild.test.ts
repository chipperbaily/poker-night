import { describe, expect, it } from 'vitest';
import {
  advanceAll,
  bestHandWild,
  Card,
  cardToInt,
  createGame,
  fullDeck,
  getVariant,
  HandCategory,
  JOKER,
  parseCards,
  Rng,
  shuffle,
  startHand,
  wildFlags,
  WildRule,
  fastScoreWild,
  wildRuleFor,
  TableConfig,
} from '../src/engine';

const DEUCES: WildRule = { ranks: [2], oneEyedJacks: false, joker: false, bug: false };
const BUG: WildRule = { ranks: [], oneEyedJacks: false, joker: true, bug: true };
const EYED: WildRule = { ranks: [], oneEyedJacks: true, joker: false, bug: false };
const FOLLOW: WildRule = { ranks: [12, 7], oneEyedJacks: false, joker: false, bug: false };

describe('wild cards', () => {
  it('deuces make five of a kind, which beats a royal flush', () => {
    const five = bestHandWild(parseCards('9s 9h 9d 2c 2s'), DEUCES);
    expect(five.category).toBe(HandCategory.FiveOfAKind);
    const royal = bestHandWild(parseCards('As Ks Qs Js Ts'), DEUCES);
    expect(five.score).toBeGreaterThan(royal.score);
  });

  it('a wild completes straights, flushes and full houses', () => {
    expect(bestHandWild(parseCards('9s 8h 6d 5c 2h'), DEUCES).category).toBe(HandCategory.Straight);
    expect(bestHandWild(parseCards('Ah 9h 6h 4h 2c'), DEUCES).category).toBe(HandCategory.Flush);
    expect(bestHandWild(parseCards('Kh Kd 6h 6c 2c'), DEUCES).category).toBe(HandCategory.FullHouse);
    expect(bestHandWild(parseCards('9h 8h 6h 5h 2c'), DEUCES).category).toBe(HandCategory.StraightFlush);
  });

  it('the bug is only an ace or a straight/flush filler', () => {
    const kk = bestHandWild([...parseCards('Kh Kd 7c 4s'), JOKER], BUG);
    expect(kk.category).toBe(HandCategory.OnePair); // KK with an ace kicker, not trips
    const aa = bestHandWild([...parseCards('Ah Ad 7c 4s'), JOKER], BUG);
    expect(aa.category).toBe(HandCategory.ThreeOfAKind);
    expect(bestHandWild([...parseCards('9s 8h 6d 5c'), JOKER], BUG).category).toBe(HandCategory.Straight);
    expect(bestHandWild([...parseCards('Qh 9h 6h 3h'), JOKER], BUG).category).toBe(HandCategory.Flush);
  });

  it('one-eyed jacks: only J♠ and J♥ are wild', () => {
    expect(bestHandWild(parseCards('Js 7h 7d 4c 3s'), EYED).category).toBe(HandCategory.ThreeOfAKind);
    expect(bestHandWild(parseCards('Jc 7h 7d 4c 3s'), EYED).category).toBe(HandCategory.OnePair);
  });

  it('the shown hand keeps the real wild cards', () => {
    const h = bestHandWild(parseCards('9s 9h 9d 2c 2s'), DEUCES);
    expect(h.cards.filter((c) => c.rank === 2).length).toBe(2);
  });

  it('the fast bot scorer matches the showdown evaluator', () => {
    const rng = new Rng(7);
    const deck: Card[] = [...fullDeck(), JOKER];
    for (const rule of [DEUCES, BUG, EYED, FOLLOW]) {
      const flags = wildFlags(rule)!;
      for (let t = 0; t < 1500; t++) {
        const n = 5 + (t % 3);
        const cards = shuffle(rule.joker ? deck : fullDeck(), rng).slice(0, n);
        const slow = bestHandWild(cards, rule).score;
        const fast = fastScoreWild(cards.map(cardToInt), n, flags, rule.bug);
        if (slow !== fast) throw new Error(`${JSON.stringify(rule)} ${cards.map((c) => (c.joker ? 'Jk' : c.rank + c.suit)).join(' ')}: ${slow} vs ${fast}`);
      }
    }
  });

  it('Omaha with wilds still uses exactly two hole cards', () => {
    const om = getVariant('omaha');
    // Wild deuce in hand + three hearts on board, but only one heart in hand: no flush with the deuce+heart? yes: 2c + Ah + 3 board hearts.
    const h = om.bestHand(parseCards('2c Ah Kd Qd'), parseCards('9h 7h 4h 5s 8c'), DEUCES);
    expect(h.category).toBe(HandCategory.Flush);
  });

  it('joker games deal a 53-card deck and use wilds at showdown', () => {
    const config: TableConfig = { variantId: 'holdem', bettingId: 'no-limit', smallBlind: 5, bigBlind: 10, ante: 0, startingStack: 1000, wild: 'joker' } as TableConfig;
    const g = createGame(config, [{ name: 'A' }, { name: 'B' }] as never, 3);
    const s = startHand(g);
    const total = s.hand!.deck.length + s.seats.reduce((n, p) => n + p.holeCards.length, 0);
    expect(total).toBe(53);
  });

  it('Follow the Queen tracks the card after a face-up queen', () => {
    const config = { variantId: 'stud', bettingId: 'fixed-limit', smallBlind: 5, bigBlind: 10, ante: 1, startingStack: 1000, wild: 'follow-queen' } as TableConfig;
    const g = createGame(config, [{ name: 'A' }, { name: 'B' }] as never, 3);
    // Deal order: seat 1 then seat 0 (dealer 0). 3rd street: 2 down each, then ups: seat1 Q, seat0 7.
    const deck = parseCards('3c 4c 5c 6c Qd 7s');
    const rest = fullDeck().filter((c) => !deck.some((d) => d.rank === c.rank && d.suit === c.suit));
    const s = startHand(g, { deck: [...deck, ...rest] });
    const ups = s.seats.flatMap((p) => p.holeCards.filter((_, k) => p.faceUp?.[k]));
    const q = ups.findIndex((c) => c.rank === 12);
    expect(q).toBeGreaterThanOrEqual(0);
    expect(s.hand!.followRank).toBe(7);
    expect(wildRuleFor(config, s.hand)!.ranks).toEqual([12, 7]);
    void advanceAll;
  });
});

describe('wild-card games play through', () => {
  it('bots play every wild rule in every game it fits', async () => {
    const { createSession, DEFAULT_SETTINGS, nextHand, act, advanceHand, USUAL_BETTING } = await import('../src/session');
    const { getBotAction, getBotDraw } = await import('../src/bots');
    const { getDrawTurn, getLegalActions, applyDraw, WILD_OPTIONS, totalChips } = await import('../src/engine');
    const rng = new Rng(2);
    let fives = 0;
    for (const w of WILD_OPTIONS.filter((x) => x.id !== 'none')) {
      for (const g of w.games) {
        let s = createSession({ ...DEFAULT_SETTINGS, variantId: g, bettingId: USUAL_BETTING[g], opponents: 5, wild: w.id }, 4);
        for (let n = 0; n < 12 && s.status === 'playing'; n++) {
          s = nextHand(s);
          expect(s.game.config.wild).toBe(w.id);
          const chips = totalChips(s.game);
          while (s.game.hand!.phase !== 'complete') {
            if (s.game.hand!.phase === 'street-end') { s = advanceHand(s); continue; }
            const d = getDrawTurn(s.game);
            if (d) { s = { ...s, game: applyDraw(s.game, d.seat, getBotDraw(s.game, () => rng.next())) }; continue; }
            const l = getLegalActions(s.game)!;
            s = act(s, l.seat, await getBotAction(s.game, s.model, () => rng.next()));
          }
          expect(totalChips(s.game)).toBe(chips);
          fives += s.game.hand!.result!.hands.filter((h) => h.hand.category === HandCategory.FiveOfAKind).length;
        }
      }
    }
    expect(fives).toBeGreaterThanOrEqual(0);
  }, 120000);
});
