/**
 * What one person at an online table may see, shaped so the normal game
 * screen can show it unchanged.
 *
 * The server keeps the real table. Each player gets `seatView`: their own
 * player view (no deck, nobody else's hidden cards), turned around so that
 * they sit in seat 0, which is where the screen expects "you" to be.
 */
import { GameEvent, GameState, getPlayerView, HandResult } from '../engine';
import { GameSession, HandRecord, TellEvent } from '../session';

/** Rotate seat numbers so `me` becomes 0. */
export function seatMapper(n: number, me: number): (i: number) => number {
  return (i) => (i < 0 || i >= n ? i : (i - me + n) % n);
}

function rotateArray<T>(a: T[], me: number): T[] {
  return a.map((_, k) => a[(k + me) % a.length]);
}

function mapEvent(e: GameEvent, f: (i: number) => number): GameEvent {
  switch (e.kind) {
    case 'blind':
    case 'draw':
    case 'action':
    case 'uncalled':
      return { ...e, seat: f(e.seat) };
    case 'deal':
      return { ...e, cards: e.cards.map((c) => ({ ...c, seat: f(c.seat) })) };
    case 'showdown':
      return { ...e, reveals: e.reveals.map((r) => ({ ...r, seat: f(r.seat) })) };
    case 'award':
      return { ...e, seats: e.seats.map(f), ...(e.high ? { high: e.high.map(f) } : {}), ...(e.low ? { low: { ...e.low, seats: e.low.seats.map(f) } } : {}) };
    default:
      return e;
  }
}

function mapResult(r: HandResult, f: (i: number) => number, me: number): HandResult {
  return {
    ...r,
    pots: r.pots.map((p) => ({
      ...p,
      eligible: p.eligible.map(f),
      winners: p.winners.map(f),
      ...(p.lowWinners ? { lowWinners: p.lowWinners.map(f) } : {}),
    })),
    hands: r.hands.map((h) => ({ ...h, seat: f(h.seat) })),
    netChange: rotateArray(r.netChange, me),
  };
}

/** Renumber every seat in a table state so `me` is seat 0. The state should already be a player view. */
export function rotateGame(g: GameState, me: number): GameState {
  const n = g.seats.length;
  if (me <= 0 || me >= n) return g;
  const f = seatMapper(n, me);
  const out: GameState = { ...g, seats: rotateArray(g.seats, me), lastDealer: g.lastDealer >= 0 ? f(g.lastDealer) : g.lastDealer };
  const h = g.hand;
  if (h) {
    out.hand = {
      ...h,
      dealerSeat: f(h.dealerSeat),
      sbSeat: f(h.sbSeat),
      bbSeat: f(h.bbSeat),
      toAct: h.toAct === null ? null : f(h.toAct),
      ...(h.drawToAct !== undefined ? { drawToAct: h.drawToAct === null ? null : f(h.drawToAct) } : {}),
      ...(h.drawQueue ? { drawQueue: h.drawQueue.map(f) } : {}),
      ...(h.passPicks ? { passPicks: rotateArray(h.passPicks, me) } : {}),
      startStacks: rotateArray(h.startStacks, me),
      events: h.events.map((e) => mapEvent(e, f)),
      result: h.result ? mapResult(h.result, f, me) : null,
    };
  }
  return out;
}

/** A finished hand as `me` may see it: their own cards and the ones shown down, nobody else's. */
export function recordView(r: HandRecord, me: number, n: number): HandRecord {
  const f = seatMapper(n, me);
  const shown = new Set(r.events.flatMap((e) => (e.kind === 'showdown' ? e.reveals.map((x) => x.seat) : [])));
  return {
    ...r,
    dealerSeat: f(r.dealerSeat),
    players: r.players.map((p) => ({ ...p, seat: f(p.seat), holeCards: p.seat === me || shown.has(p.seat) ? p.holeCards : [] })),
    events: r.events.map((e) => mapEvent(e, f)),
    decisions: (r.decisions ?? []).filter((d) => (d.seat ?? 0) === me).map(({ seat: _seat, ...d }) => d),
    // The starting snapshot holds the deck and every hand, so it never leaves the server.
    start: undefined,
  };
}

/** How many finished hands an online player is sent. */
export const VIEW_HISTORY = 30;

/**
 * The whole session as the player in seat `me` may see it, with them in seat 0.
 * `buyIns` is what that player has bought in for, so the screen's win/loss is theirs.
 */
export function seatView(s: GameSession, me: number, buyIns: number, rebuys: number): GameSession {
  const n = s.game.seats.length;
  const f = seatMapper(n, me);
  return {
    ...s,
    game: rotateGame(getPlayerView(s.game, me), me),
    history: s.history.slice(-VIEW_HISTORY).map((r) => recordView(r, me, n)),
    pendingDecisions: (s.pendingDecisions ?? []).filter((d) => (d.seat ?? 0) === me).map(({ seat: _seat, ...d }) => d),
    // A tell's truth (strong or weak) stays on the server: it would give away the bot's hand.
    tells: (s.tells ?? []).map((t) => ({ ...t, seat: f(t.seat), truth: undefined as unknown as TellEvent['truth'] })),
    handStart: undefined,
    chat: s.chat.map((c) => (c.seat === null ? c : { ...c, seat: f(c.seat) })),
    buyIns,
    rebuys,
    tableRngState: 0,
  };
}
