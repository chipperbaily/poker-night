import { expect, it } from 'vitest';
import { createSession, DEFAULT_SETTINGS, nextHand, act, advanceHand, HUMAN_SEAT, USUAL_BETTING } from '../src/session';
import { getBotAction, getBotDraw, getCoachAdvice } from '../src/bots';
import { applyDraw, cardToString, getDrawTurn, getLegalActions, getPlayerView, getVariant, Rng } from '../src/engine';

const GAMES = (process.env.AUDIT_GAMES ?? 'holdem,short-deck,omaha,omaha-hilo,stud,draw').split(',');

it('coach advice reads sensibly in every game', async () => {
  for (const g of GAMES) {
    const rng = new Rng(11);
    let s = createSession({ ...DEFAULT_SETTINGS, variantId: g, bettingId: USUAL_BETTING[g], opponents: 4 }, 21);
    const lines: string[] = [];
    for (let hand = 0; hand < 3; hand++) {
      s = nextHand(s);
      while (s.game.hand!.phase !== 'complete') {
        if (s.game.hand!.phase === 'street-end') { s = advanceHand(s); continue; }
        const d = getDrawTurn(s.game);
        if (d) { s = { ...s, game: applyDraw(s.game, d.seat, getBotDraw(s.game, () => rng.next())) }; continue; }
        const l = getLegalActions(s.game)!;
        if (l.seat === HUMAN_SEAT) {
          const a = getCoachAdvice(getPlayerView(s.game, HUMAN_SEAT), HUMAN_SEAT, l, s.model, 600);
          const h = s.game.hand!;
          lines.push(`#${h.number} ${h.street} [${s.game.seats[0].holeCards.map(cardToString).join(' ')}|${h.board.map(cardToString).join(' ')}] call ${l.callAmount} pot ${l.potTotal} opp ${a.opponents} eq ${(a.equity * 100).toFixed(0)}% -> ${a.move}${a.raiseTo ? ' ' + a.raiseTo : ''}: ${a.reason}`);
          const mv = a.move === 'fold' ? { type: 'fold' as const } : a.move === 'check' ? { type: 'check' as const } : a.move === 'call' ? { type: 'call' as const } : a.raiseTo ? { type: 'raise' as const, to: a.raiseTo } : { type: 'call' as const };
          s = act(s, l.seat, mv);
        } else s = act(s, l.seat, await getBotAction(s.game, s.model, () => rng.next()));
      }
    }
    if (process.env.AUDIT_PRINT) console.log(`==== ${getVariant(g).name}\n${lines.join('\n')}`);
    for (const l of lines) {
      expect(l.split('->')[1]).not.toMatch(/NaN|undefined|[^\d]0%/);
    }
  }
}, 120000);
