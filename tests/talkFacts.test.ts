import { describe, expect, it } from 'vitest';
import { createSession, DEFAULT_SETTINGS, nextHand, act, advanceHand, HUMAN_SEAT, USUAL_BETTING, GameSession } from '../src/session';
import { getBotAction, getBotDraw } from '../src/bots';
import { applyDraw, CATEGORY_NAMES, getDrawTurn, getLegalActions, HandCategory, Rng } from '../src/engine';
import { handFacts, lineProblem } from '../src/chat/handFacts';

const GAMES = ['holdem', 'short-deck', 'omaha', 'omaha-hilo', 'stud', 'draw'];

async function playHand(s: GameSession, rng: Rng): Promise<GameSession> {
  s = nextHand(s);
  while (s.game.hand!.phase !== 'complete') {
    if (s.game.hand!.phase === 'street-end') { s = advanceHand(s); continue; }
    const d = getDrawTurn(s.game);
    if (d) { s = { ...s, game: applyDraw(s.game, d.seat, getBotDraw(s.game, () => rng.next())) }; continue; }
    const l = getLegalActions(s.game)!;
    s = act(s, l.seat, await getBotAction(s.game, s.model, () => rng.next()));
  }
  return s;
}

describe('table talk stays true to the hand', () => {
  it('catches the wrong lines from the bug report', () => {
    // Hank won a showdown with a straight; the human showed two pair; Dmitri folded.
    const f = {
      text: '', speaker: 'dmitri', names: ['you', 'pablo', 'dmitri', 'hank', 'yuki', 'felix'], winners: ['hank'], uncontested: false,
      shown: [HandCategory.Straight, HandCategory.TwoPair], humanCat: HandCategory.TwoPair, speakerCat: null, speakerWon: false, badStreets: [],
    };
    expect(lineProblem('Dmitri (Grumpy D) wins the pot, your Straight is dead and you call the river anyway?', f)).toBeTruthy();
    expect(lineProblem("Y'all folded quicker than a cheap bronc. Hank's pot, pardner!", { ...f, speaker: 'hank', winners: ['hank'], speakerWon: true, speakerCat: HandCategory.Straight })).toBeTruthy();
    expect(lineProblem('Your straight is dead, friend.', f)).toBeTruthy();
    expect(lineProblem('Queens and nines, pardner? My straight rode off with your chips!', { ...f, speaker: 'hank', speakerWon: true, speakerCat: HandCategory.Straight })).toBeNull();
    expect(lineProblem('Hank caught his straight. I was smart to get out early.', f)).toBeNull();
    expect(lineProblem('Nice two pair, but Hank had the straight.', f)).toBeNull();
    expect(lineProblem('Pablo wins again?', f)).toBeTruthy();
    expect(lineProblem('That flush was pretty.', f)).toBeTruthy();
    expect(lineProblem('What a river!', { ...f, badStreets: ['flop', 'turn', 'river'] })).toBeTruthy();
  });

  it('builds correct facts for hundreds of simulated hands in every game', async () => {
    let checked = 0;
    let showdowns = 0;
    for (const g of GAMES) {
      const rng = new Rng(5);
      let s = createSession({ ...DEFAULT_SETTINGS, variantId: g, bettingId: USUAL_BETTING[g], opponents: 5 }, 9);
      for (let n = 0; n < 40 && s.status === 'playing'; n++) {
        s = await playHand(s, rng);
        const r = s.game.hand!.result!;
        const winnerSeats = [...new Set(r.pots.flatMap((p) => [...p.winners, ...(p.lowWinners ?? [])]))];
        for (let seat = 1; seat < s.game.seats.length; seat++) {
          if (s.game.seats[seat].stack + (r.netChange[seat] < 0 ? -r.netChange[seat] : 0) <= 0) continue;
          const f = handFacts(s.game, seat)!;
          checked++;
          // The facts name the real winners and how the hand ended.
          expect(f.winners.sort()).toEqual(winnerSeats.map((i) => s.game.seats[i].name.toLowerCase()).sort());
          expect(f.uncontested).toBe(r.reason === 'uncontested');
          expect(f.text).toContain(r.reason === 'uncontested' ? 'NO showdown' : 'a showdown');
          for (const h of r.hands) expect(f.text).toContain(h.hand.description);
          expect(f.text).toContain(winnerSeats.includes(seat) ? 'you WON' : 'This hand you');
          expect(f.text).not.toMatch(/undefined|NaN/);
          if (g === 'draw') expect(f.text).not.toMatch(/flop|turn|river/i);
          if (g === 'stud') expect(f.text).not.toMatch(/flop|turn/i);

          // True lines pass; lines that contradict the hand are caught.
          const winner = s.game.seats[winnerSeats[0]].name;
          const notWinner = s.game.seats.find((_, i) => !winnerSeats.includes(i) && i !== seat)?.name;
          const me = s.game.seats[seat].name;
          if (winner !== me) expect(lineProblem(`Nice pot for ${winner}.`, f)).toBeNull();
          expect(lineProblem(`${me} takes it down!`, f)).toBeTruthy();
          if (notWinner && notWinner !== me) expect(lineProblem(`${notWinner} wins the pot!`, f)).toBeTruthy();
          if (r.reason === 'uncontested') {
            expect(lineProblem('What a showdown!', f)).toBeTruthy();
            expect(lineProblem('Folded like a lawn chair, all of you.', f)).toBeNull();
          } else {
            showdowns++;
            expect(lineProblem("Y'all folded quicker than a cheap bronc.", f)).toBeTruthy();
            const cat = r.hands[0].hand.category;
            if (cat >= HandCategory.Straight) expect(lineProblem(`That ${CATEGORY_NAMES[cat].toLowerCase()} was something.`, f)).toBeNull();
            const human = r.hands.find((h) => h.seat === HUMAN_SEAT);
            const wrong = human && human.hand.category !== HandCategory.Flush ? 'flush' : 'straight';
            if (human && human.hand.category !== HandCategory.StraightFlush) expect(lineProblem(`Your ${wrong} is dead.`, f)).toBeTruthy();
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(500);
    expect(showdowns).toBeGreaterThan(50);
  }, 180000);
});
