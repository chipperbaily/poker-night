import { describe, expect, it } from 'vitest';
import { advanceAll, applyAction, createGame, fullDeck, parseCards, sameCard, startHand } from '../src/engine';
import { describeShowdown, readHand } from '../src/lingo';

const read = (hole: string, board: string) => readHand(parseCards(hole), parseCards(board));

describe('readHand', () => {
  it('names preflop hands', () => {
    expect(read('As Ad', '').made).toContain('Pocket Rockets');
    expect(read('Ah Kh', '').made).toContain('Big Slick');
    expect(read('7c 2d', '').tier).toBe('weak');
  });
  it('top pair with kicker', () => {
    expect(read('Ah Kd', 'Ac 7s 2d').made).toBe('Top pair, Aces (King kicker)');
  });
  it('overpair and set', () => {
    expect(read('Qh Qd', 'Jc 7s 2d').made).toBe('Overpair, Queens');
    expect(read('7h 7d', 'Jc 7s 2d').made).toBe('A set of Sevens!');
  });
  it('flush draw and straight draw', () => {
    const r = read('9h 8h', 'Th 7c 2h');
    expect(r.draws.join(' ')).toContain('Flush draw: 9 outs');
    expect(r.draws.join(' ')).toContain('Open-ended straight draw: 8 outs');
    expect(r.outs).toBe(15);
    expect(r.hitChance!).toBeGreaterThan(0.5);
  });
  it('gutshot', () => {
    expect(read('9c 8d', 'Jh 7c 2s').draws.join(' ')).toContain('Gutshot');
  });
  it('nut flush made', () => {
    expect(read('Ah 3h', 'Kh 7h 2h').made).toContain('nut flush');
  });
});

describe('describeShowdown', () => {
  function play(deckFront: string) {
    const front = parseCards(deckFront);
    const deck = [...front, ...fullDeck().filter((c) => !front.some((f) => sameCard(f, c)))];
    let s = startHand(
      createGame({ variantId: 'holdem', bettingId: 'no-limit', smallBlind: 5, bigBlind: 10, ante: 0, startingStack: 1000 },
        [{ id: 'a', name: 'Ann', isHuman: true }, { id: 'b', name: 'Bob', isHuman: false }], 1),
      { deck },
    );
    s = advanceAll(applyAction(s, 0, { type: 'raise', to: 1000 }));
    s = advanceAll(applyAction(s, 1, { type: 'call' }));
    return describeShowdown(s)!;
  }
  // deal order heads-up: Bob, Ann, Bob, Ann, then board
  it('kicker decides', () => {
    const d = play('Ac Ad Qd Kd As 7h 9c Jh 3s');
    expect(d.tag).toBe('kicker');
    expect(d.headline).toBe('DECIDED BY THE KICKER!');
  });
  it('river suck-out', () => {
    // Ann AA, Bob KK; river K
    const d = play('Kc Ac Kd Ad 2s 7h 9c Jh Ks');
    expect(d.tag).toBe('suckout');
    expect(d.headline).toBe('RIVER SUCK-OUT!');
  });
});

describe('street banner', () => {
  it('does not call a card that adds draws a brick', async () => {
    const { boardTexture, whatChangedForYou } = await import('../src/lingo');
    const { parseCards } = await import('../src/engine');
    const board = parseCards('6d 8s Kc 9s');
    const t = boardTexture(board, [board[3]])!;
    expect(t).not.toMatch(/brick/i);
    const you = whatChangedForYou(parseCards('5s Qs'), board, 1, 'holdem')!;
    expect(you).toMatch(/flush draw/i);
    expect(you).toMatch(/gutshot/i);
    // A real blank stays a blank, and nothing is said about your hand.
    const b2 = parseCards('Kd 8s 3c 2h');
    expect(boardTexture(b2, [b2[3]])).toMatch(/blank/i);
    expect(whatChangedForYou(parseCards('Jd Td'), b2, 1, 'holdem')).toBeNull();
  });
});
