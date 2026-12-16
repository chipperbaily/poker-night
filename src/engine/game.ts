/**
 * The poker game engine: a pure state machine.
 *
 * Every function takes a GameState and returns a NEW GameState (the input is
 * never mutated). State is plain JSON, so it can be saved and restored as-is.
 * The engine knows nothing about UI, bots, timing or storage.
 */
import { Card, fullDeck, shuffle } from './cards';
import { CATEGORY_NAMES, explainComparison } from './evaluator';
import { getBettingStructure } from './betting/structures';
import { computePots } from './pots';
import { Rng } from './rng';
import {
  ActionKind,
  EngineError,
  GameEvent,
  GameState,
  HandResult,
  LegalActions,
  PlayerAction,
  PotResult,
  Seat,
  ShowdownHand,
  TableConfig,
} from './types';
import { getVariant } from './variants';

export interface NewPlayer {
  id: string;
  name: string;
  isHuman: boolean;
  stack?: number;
  meta?: Record<string, unknown>;
}

export function createGame(config: TableConfig, players: NewPlayer[], seed: number): GameState {
  if (players.length < 2) throw new EngineError('Need at least 2 players');
  getVariant(config.variantId);
  getBettingStructure(config.bettingId);
  return {
    schemaVersion: 1,
    config: { ...config },
    seats: players.map((p) => newSeat(p, config.startingStack)),
    hand: null,
    lastDealer: -1,
    handsPlayed: 0,
    rngState: seed >>> 0,
  };
}

export function newSeat(p: NewPlayer, defaultStack: number): Seat {
  return {
    id: p.id,
    name: p.name,
    isHuman: p.isHuman,
    meta: p.meta,
    stack: p.stack ?? defaultStack,
    holeCards: [],
    status: 'out',
    betThisStreet: 0,
    totalBet: 0,
    hasActed: false,
    lastAction: null,
  };
}

// ---------------------------------------------------------------- helpers

const clone = <T>(x: T): T => structuredClone(x);

/** Next seat index after `from` (clockwise) matching `pred`, or -1. */
function nextSeat(s: GameState, from: number, pred: (seat: Seat, i: number) => boolean): number {
  const n = s.seats.length;
  for (let k = 1; k <= n; k++) {
    const i = (from + k + n) % n;
    if (pred(s.seats[i], i)) return i;
  }
  return -1;
}

const inHand = (seat: Seat) => seat.status === 'active' || seat.status === 'allin';

function needsToAct(s: GameState, seat: Seat): boolean {
  return seat.status === 'active' && (!seat.hasActed || seat.betThisStreet < s.hand!.currentBet);
}

export function potTotal(s: GameState): number {
  return s.seats.reduce((a, p) => a + p.totalBet, 0);
}

function putIn(seat: Seat, amount: number): number {
  const a = Math.min(amount, seat.stack);
  seat.stack -= a;
  seat.betThisStreet += a;
  seat.totalBet += a;
  if (seat.stack === 0 && seat.status === 'active') seat.status = 'allin';
  return a;
}

function deal(s: GameState, count: number): Card[] {
  const h = s.hand!;
  if (h.deck.length < count) throw new EngineError('Deck ran out');
  return h.deck.splice(0, count);
}

function log(s: GameState, e: GameEvent) {
  s.hand!.events.push(e);
}

export function canStartHand(s: GameState): boolean {
  return s.seats.filter((p) => p.stack > 0).length >= 2 && (!s.hand || s.hand.phase === 'complete');
}

// ---------------------------------------------------------------- hand start

export interface StartHandOptions {
  /** Fixed deck order (tests, replays). Cards are dealt from the front. */
  deck?: Card[];
}

export function startHand(prev: GameState, opts: StartHandOptions = {}): GameState {
  if (!canStartHand(prev)) throw new EngineError('Cannot start a hand now');
  const s = clone(prev);
  const variant = getVariant(s.config.variantId);
  const rng = new Rng(s.rngState);

  for (const seat of s.seats) {
    seat.holeCards = [];
    seat.betThisStreet = 0;
    seat.totalBet = 0;
    seat.hasActed = false;
    seat.lastAction = null;
    seat.status = seat.stack > 0 ? 'active' : 'out';
  }
  const live = (p: Seat) => p.status !== 'out';
  const dealer = nextSeat(s, s.lastDealer < 0 ? -1 : s.lastDealer, live);
  const headsUp = s.seats.filter(live).length === 2;
  const sb = headsUp ? dealer : nextSeat(s, dealer, live);
  const bb = nextSeat(s, sb, live);

  s.hand = {
    number: s.handsPlayed + 1,
    dealerSeat: dealer,
    sbSeat: sb,
    bbSeat: bb,
    streetIndex: 0,
    street: variant.streets[0].name,
    phase: 'betting',
    board: [],
    deck: opts.deck ? opts.deck.slice() : shuffle(fullDeck(), rng),
    currentBet: 0,
    lastRaiseSize: s.config.bigBlind,
    raisesThisStreet: 1, // the big blind counts as the opening bet
    toAct: null,
    startStacks: s.seats.map((p) => p.stack),
    events: [],
    result: null,
  };
  s.rngState = rng.state;
  s.lastDealer = dealer;
  log(s, { kind: 'hand-start', handNumber: s.hand.number, dealerSeat: dealer });

  if (s.config.ante > 0) {
    for (let i = 0; i < s.seats.length; i++) {
      const p = s.seats[i];
      if (!live(p)) continue;
      const amt = putIn(p, s.config.ante);
      p.betThisStreet = 0; // antes are dead money, not part of the street bet
      log(s, { kind: 'blind', seat: i, blind: 'ante', amount: amt, allIn: p.stack === 0 });
    }
  }
  const sbAmt = putIn(s.seats[sb], s.config.smallBlind);
  log(s, { kind: 'blind', seat: sb, blind: 'small', amount: sbAmt, allIn: s.seats[sb].stack === 0 });
  const bbAmt = putIn(s.seats[bb], s.config.bigBlind);
  log(s, { kind: 'blind', seat: bb, blind: 'big', amount: bbAmt, allIn: s.seats[bb].stack === 0 });
  s.hand.currentBet = s.config.bigBlind;

  // Deal hole cards one at a time starting left of the dealer, like a real table.
  for (let r = 0; r < variant.holeCards; r++) {
    let i = dealer;
    for (let k = 0; k < s.seats.length; k++) {
      i = nextSeat(s, i, (p) => p.status !== 'out' && p.status !== 'folded');
      if (s.seats[i].holeCards.length === r) s.seats[i].holeCards.push(...deal(s, 1));
    }
  }

  s.hand.toAct = nextSeat(s, bb, (p) => needsToAct(s, p));
  if (s.hand.toAct === -1) s.hand.toAct = null;
  return settle(s);
}

// ---------------------------------------------------------------- actions

export function getLegalActions(s: GameState): LegalActions | null {
  const h = s.hand;
  if (!h || h.phase !== 'betting' || h.toAct === null) return null;
  const seat = s.seats[h.toAct];
  const toCall = Math.max(0, h.currentBet - seat.betThisStreet);
  const othersCanAct = s.seats.some((p, i) => i !== h.toAct && p.status === 'active');
  const reopened = !seat.hasActed; // a short all-in raise does not reopen the betting
  const limits = getBettingStructure(s.config.bettingId).raiseLimits({
    bigBlind: s.config.bigBlind,
    streetIndex: h.streetIndex,
    currentBet: h.currentBet,
    lastRaiseSize: h.lastRaiseSize,
    raisesThisStreet: h.currentBet === 0 ? 0 : h.raisesThisStreet,
    playerBet: seat.betThisStreet,
    playerStack: seat.stack,
    potTotal: potTotal(s),
  });
  // Raising is pointless if every opponent is already all-in or folded.
  const canRaise = reopened && othersCanAct && limits.minTo !== null;
  return {
    seat: h.toAct,
    canFold: true,
    canCheck: toCall === 0,
    canCall: toCall > 0,
    callAmount: Math.min(toCall, seat.stack),
    canRaise,
    isOpeningBet: h.currentBet === 0,
    minRaiseTo: canRaise ? limits.minTo : null,
    maxRaiseTo: canRaise ? limits.maxTo : null,
    currentBet: h.currentBet,
    potTotal: potTotal(s),
  };
}

export function applyAction(prev: GameState, seatIndex: number, action: PlayerAction): GameState {
  const legal = getLegalActions(prev);
  if (!legal) throw new EngineError('No action expected now');
  if (legal.seat !== seatIndex) throw new EngineError(`Not seat ${seatIndex}'s turn`);

  const s = clone(prev);
  const h = s.hand!;
  const seat = s.seats[seatIndex];
  let kind: ActionKind;
  let amount = 0;

  switch (action.type) {
    case 'fold':
      kind = 'fold';
      seat.status = 'folded';
      break;
    case 'check':
      if (!legal.canCheck) throw new EngineError('Cannot check facing a bet');
      kind = 'check';
      break;
    case 'call':
      if (!legal.canCall) throw new EngineError('Nothing to call');
      kind = 'call';
      amount = putIn(seat, legal.callAmount);
      break;
    case 'raise': {
      if (!legal.canRaise) throw new EngineError('Raising is not allowed');
      const to = Math.round(action.to);
      if (to < legal.minRaiseTo! || to > legal.maxRaiseTo!) {
        throw new EngineError(`Raise must be between ${legal.minRaiseTo} and ${legal.maxRaiseTo}`);
      }
      kind = h.currentBet === 0 ? 'bet' : 'raise';
      amount = putIn(seat, to - seat.betThisStreet);
      const raiseSize = to - h.currentBet;
      if (raiseSize >= h.lastRaiseSize) {
        // Full raise: everyone else gets to act again.
        h.lastRaiseSize = raiseSize;
        h.raisesThisStreet = h.currentBet === 0 ? 1 : h.raisesThisStreet + 1;
        for (const p of s.seats) if (p !== seat) p.hasActed = false;
      }
      h.currentBet = to;
      break;
    }
  }
  seat.hasActed = true;
  seat.lastAction = kind;
  log(s, {
    kind: 'action',
    seat: seatIndex,
    street: h.street,
    action: kind,
    amount,
    toTotal: seat.betThisStreet,
    allIn: seat.status === 'allin',
  });

  h.toAct = nextSeat(s, seatIndex, (p) => needsToAct(s, p));
  if (h.toAct === -1) h.toAct = null;
  return settle(s);
}

// ---------------------------------------------------------------- progression

/**
 * After an action: if the betting round is over (or only one player is
 * left), stop in the 'street-end' phase. Nothing else happens until
 * `advance` is called, which lets the UI pause so everyone can see the
 * last action before the chips are gathered and the next card is dealt.
 * Mutates `s`.
 */
function settle(s: GameState): GameState {
  const h = s.hand!;
  const contenders = s.seats.filter(inHand);
  if (contenders.length === 1 || h.toAct === null) {
    h.phase = 'street-end';
    h.toAct = null;
  }
  return s;
}

/**
 * Move on from a finished betting round: award an uncontested pot, go to
 * showdown, or deal the next street. When nobody can bet on the new street
 * (everyone all-in), it stops in 'street-end' again, one card at a time.
 */
export function advance(prev: GameState): GameState {
  if (prev.hand?.phase !== 'street-end') throw new EngineError('Nothing to advance');
  const s = clone(prev);
  const h = s.hand!;
  const variant = getVariant(s.config.variantId);
  h.phase = 'betting';
  returnUncalled(s);
  if (s.seats.filter(inHand).length === 1) {
    finishUncontested(s);
    return s;
  }
  if (h.streetIndex === variant.streets.length - 1) {
    finishShowdown(s);
    return s;
  }
  h.streetIndex += 1;
  const street = variant.streets[h.streetIndex];
  h.street = street.name;
  h.currentBet = 0;
  h.lastRaiseSize = s.config.bigBlind;
  h.raisesThisStreet = 0;
  for (const p of s.seats) {
    p.betThisStreet = 0;
    p.hasActed = false;
    if (p.status === 'active') p.lastAction = null;
  }
  const newCards = deal(s, street.boardCards);
  h.board.push(...newCards);
  log(s, { kind: 'street', street: street.name, newCards, board: h.board.slice() });

  // If fewer than two players can still bet, nobody acts on this street.
  const canBet = s.seats.filter((p) => p.status === 'active').length;
  const next = canBet >= 2 ? nextSeat(s, h.dealerSeat, (p) => needsToAct(s, p)) : -1;
  h.toAct = next === -1 ? null : next;
  return settle(s);
}

/** Advance through every pause until someone must act or the hand is over (tests, simulations). */
export function advanceAll(state: GameState): GameState {
  let s = state;
  while (s.hand?.phase === 'street-end') s = advance(s);
  return s;
}

/** If the top bettor was not fully called, give back the excess. */
function returnUncalled(s: GameState) {
  const bets = s.seats.map((p) => p.betThisStreet);
  const top = Math.max(...bets);
  const topSeats = bets.flatMap((b, i) => (b === top ? [i] : []));
  if (top === 0 || topSeats.length > 1) return;
  const second = Math.max(0, ...bets.filter((_, i) => i !== topSeats[0]));
  const excess = top - second;
  if (excess <= 0) return;
  const p = s.seats[topSeats[0]];
  p.stack += excess;
  p.betThisStreet -= excess;
  p.totalBet -= excess;
  if (p.status === 'allin' && p.stack > 0) p.status = 'active';
  s.hand!.currentBet = second;
  log(s, { kind: 'uncalled', seat: topSeats[0], amount: excess });
}

function finishUncontested(s: GameState) {
  const h = s.hand!;
  const winner = s.seats.findIndex(inHand);
  const amount = potTotal(s);
  s.seats[winner].stack += amount;
  log(s, { kind: 'award', seats: [winner], amount, potIndex: 0, description: 'everyone else folded' });
  const pot: PotResult = {
    amount,
    eligible: [winner],
    winners: [winner],
    explanation: [`${s.seats[winner].name} wins because everyone else folded`],
  };
  completeHand(s, { reason: 'uncontested', pots: [pot], hands: [], netChange: [], summary: [] });
  h.result!.summary = [`${s.seats[winner].name} wins $${amount} (everyone else folded)`];
}

function finishShowdown(s: GameState) {
  const h = s.hand!;
  const variant = getVariant(s.config.variantId);
  const hands: ShowdownHand[] = [];
  s.seats.forEach((p, i) => {
    if (inHand(p)) hands.push({ seat: i, holeCards: p.holeCards, hand: variant.bestHand(p.holeCards, h.board) });
  });
  const handOf = (seat: number) => hands.find((x) => x.seat === seat)!.hand;
  log(s, {
    kind: 'showdown',
    reveals: hands.map((x) => ({ seat: x.seat, cards: x.holeCards, description: x.hand.description })),
  });

  const pots = computePots(
    s.seats.map((p) => p.totalBet),
    s.seats.map(inHand),
  );
  const results: PotResult[] = [];
  const summary: string[] = [];
  const name = (i: number) => s.seats[i].name;

  pots.forEach((pot, potIndex) => {
    const best = Math.max(...pot.eligible.map((i) => handOf(i).score));
    const winners = pot.eligible.filter((i) => handOf(i).score === best);
    // Split evenly; odd chips go to winners closest to the left of the dealer.
    const ordered = orderFromDealer(s, winners);
    const share = Math.floor(pot.amount / winners.length);
    let rem = pot.amount - share * winners.length;
    for (const w of ordered) {
      s.seats[w].stack += share + (rem > 0 ? 1 : 0);
      rem--;
    }
    const winHand = handOf(winners[0]);
    const explanation: string[] = [];
    if (winners.length > 1) explanation.push(`${winners.map(name).join(' and ')} tie with ${winHand.description}: pot is split`);
    for (const l of pot.eligible.filter((i) => !winners.includes(i))) {
      const lose = handOf(l);
      if (lose.description === winHand.description) {
        // Same named hand: decided by kickers.
        const why = explainComparison(winHand, lose).split('; ')[1] ?? 'higher cards';
        explanation.push(`${name(l)} also had ${lose.description}, but ${name(winners[0])} wins: ${why}`);
      } else if (lose.category === winHand.category) {
        explanation.push(`${name(winners[0])}'s ${winHand.description} beats ${name(l)}'s ${lose.description} (higher ${CATEGORY_NAMES[winHand.category].toLowerCase()})`);
      } else {
        explanation.push(`${name(winners[0])}'s ${winHand.description} beats ${name(l)}'s ${lose.description} (${explainComparison(winHand, lose)})`);
      }
    }
    const label = pots.length === 1 ? 'the pot' : potIndex === 0 ? 'the main pot' : `side pot ${potIndex}`;
    summary.push(
      winners.length > 1
        ? `${winners.map(name).join(' and ')} split ${label} ($${pot.amount}) with ${winHand.description}`
        : `${name(winners[0])} wins ${label} ($${pot.amount}) with ${winHand.description}`,
    );
    log(s, { kind: 'award', seats: winners, amount: pot.amount, potIndex, description: winHand.description });
    results.push({ amount: pot.amount, eligible: pot.eligible, winners, winningHand: winHand.description, explanation });
  });

  completeHand(s, { reason: 'showdown', pots: results, hands, netChange: [], summary });
}

function orderFromDealer(s: GameState, seats: number[]): number[] {
  const n = s.seats.length;
  const d = s.hand!.dealerSeat;
  return seats.slice().sort((a, b) => ((a - d - 1 + n) % n) - ((b - d - 1 + n) % n));
}

function completeHand(s: GameState, result: HandResult) {
  const h = s.hand!;
  result.netChange = s.seats.map((p, i) => p.stack - h.startStacks[i]);
  h.result = result;
  h.phase = 'complete';
  h.toAct = null;
  for (const p of s.seats) {
    p.betThisStreet = 0;
    p.totalBet = 0;
  }
  s.handsPlayed += 1;
}

// ---------------------------------------------------------------- table management

/** Replace or add a seat between hands (e.g. rebuy, new bot). */
export function setSeat(prev: GameState, index: number, player: NewPlayer): GameState {
  if (prev.hand && prev.hand.phase !== 'complete') throw new EngineError('Cannot change seats mid-hand');
  const s = clone(prev);
  s.seats[index] = newSeat(player, s.config.startingStack);
  return s;
}

export function rebuy(prev: GameState, index: number, amount: number): GameState {
  if (prev.hand && prev.hand.phase !== 'complete') throw new EngineError('Cannot rebuy mid-hand');
  const s = clone(prev);
  s.seats[index].stack += amount;
  return s;
}

/** Total chips on the table, used by tests to check nothing is created or lost. */
export function totalChips(s: GameState): number {
  return s.seats.reduce((a, p) => a + p.stack + p.totalBet, 0);
}
