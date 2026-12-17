/**
 * The poker game engine: a pure state machine.
 *
 * Every function takes a GameState and returns a NEW GameState (the input is
 * never mutated). State is plain JSON, so it can be saved and restored as-is.
 * The engine knows nothing about UI, bots, timing or storage.
 */
import { Card, fullDeck, JOKER, shuffle } from './cards';
import { wildRuleFor } from './wild';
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
import { getVariant, PokerVariant, StreetDef } from './variants';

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
  if (h.deck.length < count && h.discards?.length) {
    // Draw games: when the deck runs out, the discards are shuffled and used.
    const rng = new Rng(s.rngState);
    h.deck.push(...shuffle(h.discards, rng));
    h.discards = [];
    s.rngState = rng.state;
  }
  if (h.deck.length < count) throw new EngineError('Deck ran out');
  return h.deck.splice(0, count);
}

/** The deck for a hand: the variant's, plus the joker in joker-wild games. */
function deckFor(s: GameState, variant: PokerVariant): Card[] {
  const deck = variant.deck?.() ?? fullDeck();
  if (s.config.wild === 'joker' && variant.wildOk) deck.push({ ...JOKER });
  return deck;
}

/** Follow the Queen: a face-up card was dealt. */
function followQueen(s: GameState, c: Card) {
  const h = s.hand!;
  if (s.config.wild !== 'follow-queen') return;
  if (c.rank === 12) {
    h.followPending = true;
    h.followRank = null;
  } else if (h.followPending) {
    h.followPending = false;
    h.followRank = c.rank;
  }
}

/** Stud: deal this street's face-down and face-up cards to everyone still in. */
function dealStreetCards(s: GameState, street: StreetDef) {
  const down = street.downCards ?? 0;
  const up = street.upCards ?? 0;
  if (!down && !up) return;
  const h = s.hand!;
  const dealt: { seat: number; up: Card[]; down: number }[] = [];
  const order: number[] = [];
  let i = h.dealerSeat;
  for (let k = 0; k < s.seats.length; k++) {
    i = (i + 1) % s.seats.length;
    if (inHand(s.seats[i])) order.push(i);
  }
  const ups = new Map<number, Card[]>(order.map((x) => [x, []]));
  for (let r = 0; r < down + up; r++) {
    for (const x of order) {
      const p = s.seats[x];
      const c = deal(s, 1)[0];
      const isUp = r >= down;
      p.holeCards.push(c);
      p.faceUp = [...(p.faceUp ?? []), isUp];
      if (isUp) {
        ups.get(x)!.push(c);
        followQueen(s, c);
      }
    }
  }
  for (const x of order) dealt.push({ seat: x, up: ups.get(x)!, down });
  log(s, { kind: 'deal', street: street.name, cards: dealt });
}

const STUD_SUIT_ORDER: Record<string, number> = { c: 0, d: 1, h: 2, s: 3 };

/** Stud: the face-up cards a player is showing. */
export function upCardsOf(seat: Seat): Card[] {
  return seat.holeCards.filter((_, k) => seat.faceUp?.[k]);
}

/** Stud: strength of the cards showing (pairs, trips, then high cards; straights and flushes don't count). */
function showingScore(cards: Card[]): number {
  const counts = new Map<number, number>();
  for (const c of cards) counts.set(c.rank, (counts.get(c.rank) ?? 0) + 1);
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const top = groups[0]?.[1] ?? 0;
  const cat = top === 4 ? 7 : top === 3 ? 3 : top === 2 && groups[1]?.[1] === 2 ? 2 : top === 2 ? 1 : 0;
  let v = cat;
  for (let k = 0; k < 4; k++) v = v * 15 + (groups[k]?.[0] ?? 0);
  return v;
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
    delete seat.faceUp;
    seat.betThisStreet = 0;
    seat.totalBet = 0;
    seat.hasActed = false;
    seat.lastAction = null;
    seat.status = seat.stack > 0 ? 'active' : 'out';
  }
  const live = (p: Seat) => p.status !== 'out';
  const dealer = nextSeat(s, s.lastDealer < 0 ? -1 : s.lastDealer, live);
  const headsUp = s.seats.filter(live).length === 2;
  const studStyle = variant.forcedBets === 'bring-in';
  const sb = studStyle ? -1 : headsUp ? dealer : nextSeat(s, dealer, live);
  const bb = studStyle ? -1 : nextSeat(s, sb, live);

  s.hand = {
    number: s.handsPlayed + 1,
    dealerSeat: dealer,
    sbSeat: sb,
    bbSeat: bb,
    streetIndex: 0,
    street: variant.streets[0].name,
    phase: 'betting',
    board: [],
    deck: opts.deck ? opts.deck.slice() : shuffle(deckFor(s, variant), rng),
    ...(s.config.wild === 'follow-queen' ? { followRank: null, followPending: false } : {}),
    discards: [],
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
  if (studStyle) return startStudBetting(s, variant);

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

  dealStreetCards(s, variant.streets[0]);

  s.hand.toAct = nextSeat(s, bb, (p) => needsToAct(s, p));
  if (s.hand.toAct === -1) s.hand.toAct = null;
  return settle(s);
}

/** Stud: deal third street, then the lowest face-up card posts the bring-in and the action starts to its left. */
function startStudBetting(s: GameState, variant: PokerVariant): GameState {
  const h = s.hand!;
  dealStreetCards(s, variant.streets[0]);
  let bringIn = -1;
  let low = Infinity;
  s.seats.forEach((p, i) => {
    if (!inHand(p)) return;
    const c = upCardsOf(p)[0];
    if (!c) return;
    // Stud: the lowest card (ties by suit: clubs lowest). Razz: the highest.
    const v = variant.bringInValue ? variant.bringInValue(c) : c.rank * 4 + STUD_SUIT_ORDER[c.suit];
    if (v < low) {
      low = v;
      bringIn = i;
    }
  });
  h.bbSeat = bringIn;
  const amt = putIn(s.seats[bringIn], s.config.smallBlind);
  log(s, { kind: 'blind', seat: bringIn, blind: 'bring-in', amount: amt, allIn: s.seats[bringIn].stack === 0 });
  h.currentBet = amt;
  h.raisesThisStreet = 0;
  h.bringInPending = true;
  const t = nextSeat(s, bringIn, (p) => needsToAct(s, p));
  h.toAct = t === -1 ? null : t;
  return settle(s);
}

/** Who acts first on a later street: in Stud the best showing hand, otherwise the first player left of the dealer. */
function firstToAct(s: GameState, variant: PokerVariant): number {
  const h = s.hand!;
  if (variant.forcedBets === 'bring-in') {
    let best = -1;
    let bestScore = -1;
    let i = h.dealerSeat;
    for (let k = 0; k < s.seats.length; k++) {
      i = (i + 1) % s.seats.length;
      const p = s.seats[i];
      if (!needsToAct(s, p)) continue;
      const sc = (variant.showingScore ?? showingScore)(upCardsOf(p));
      if (sc > bestScore) {
        bestScore = sc;
        best = i;
      }
    }
    return best;
  }
  return nextSeat(s, h.dealerSeat, (p) => needsToAct(s, p));
}

// ---------------------------------------------------------------- actions

export function getLegalActions(s: GameState): LegalActions | null {
  const h = s.hand;
  if (!h || h.phase !== 'betting' || h.toAct === null) return null;
  const seat = s.seats[h.toAct];
  const toCall = Math.max(0, h.currentBet - seat.betThisStreet);
  const othersCanAct = s.seats.some((p, i) => i !== h.toAct && p.status === 'active');
  const reopened = !seat.hasActed; // a short all-in raise does not reopen the betting
  // Stud bring-in: the first raise "completes" to a full bet, as if nobody had bet yet.
  const pending = !!h.bringInPending;
  const limits = getBettingStructure(s.config.bettingId).raiseLimits({
    bigBlind: s.config.bigBlind,
    streetIndex: h.streetIndex,
    bigBetFromStreet: getVariant(s.config.variantId).bigBetFromStreet,
    currentBet: pending ? 0 : h.currentBet,
    lastRaiseSize: h.lastRaiseSize,
    raisesThisStreet: h.currentBet === 0 || pending ? 0 : h.raisesThisStreet,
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
    isCompletion: pending || undefined,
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
      if (h.bringInPending) {
        // Completing the bring-in counts as the opening bet.
        h.bringInPending = false;
        h.lastRaiseSize = Math.max(s.config.bigBlind, raiseSize);
        h.raisesThisStreet = 1;
        for (const p of s.seats) if (p !== seat) p.hasActed = false;
      } else if (raiseSize >= h.lastRaiseSize) {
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
  h.bringInPending = false;
  // Pineapple: throw a card away before this street's cards come.
  if (street.discard) return startCardPhase(s, 'discard', street.discard);
  return dealStreet(s, variant);
}

/** Deal the current street's cards, then any passes, roll-ups and draws, then the betting. */
function dealStreet(s: GameState, variant: PokerVariant): GameState {
  const h = s.hand!;
  const street = variant.streets[h.streetIndex];
  const newCards = deal(s, street.boardCards);
  h.board.push(...newCards);
  log(s, { kind: 'street', street: street.name, newCards, board: h.board.slice() });
  dealStreetCards(s, street);
  if (street.pass?.length) {
    h.passLeft = street.pass.slice(1);
    return startCardPhase(s, 'pass', street.pass[0]);
  }
  return afterPasses(s, variant);
}

function afterPasses(s: GameState, variant: PokerVariant): GameState {
  const h = s.hand!;
  const street = variant.streets[h.streetIndex];
  if (street.reveal) rollUp(s, street.name, street.reveal);
  // Everyone still in (all-in players too) gets to swap cards.
  if (street.draw) return startCardPhase(s, 'draw', street.draw);
  return startStreetBetting(s, variant);
}

/** Players take turns with their cards, starting left of the dealer: swap, throw away or pass. */
function startCardPhase(s: GameState, mode: 'draw' | 'discard' | 'pass', count: number): GameState {
  const h = s.hand!;
  const queue: number[] = [];
  let i = h.dealerSeat;
  for (let k = 0; k < s.seats.length; k++) {
    i = (i + 1) % s.seats.length;
    if (inHand(s.seats[i])) queue.push(i);
  }
  h.phase = 'draw';
  h.drawMode = mode;
  h.drawCount = count;
  h.drawQueue = queue;
  h.drawToAct = queue[0] ?? null;
  h.toAct = null;
  if (mode === 'pass') h.passPicks = s.seats.map(() => null);
  else delete h.passPicks;
  return s;
}

/**
 * Roll-up games: each player still in turns over `n` more of their face-down cards,
 * lowest first (so the best cards stay hidden longest).
 */
function rollUp(s: GameState, streetName: string, n: number) {
  const h = s.hand!;
  const cards: { seat: number; up: Card[]; down: number }[] = [];
  let i = h.dealerSeat;
  for (let k = 0; k < s.seats.length; k++) {
    i = (i + 1) % s.seats.length;
    const p = s.seats[i];
    if (!inHand(p)) continue;
    const up = (p.faceUp ??= p.holeCards.map(() => false));
    const shown: Card[] = [];
    for (let r = 0; r < n; r++) {
      let pick = -1;
      p.holeCards.forEach((c, j) => {
        if (up[j]) return;
        const v = c.rank * 4 + STUD_SUIT_ORDER[c.suit];
        if (pick < 0 || v < p.holeCards[pick].rank * 4 + STUD_SUIT_ORDER[p.holeCards[pick].suit]) pick = j;
      });
      if (pick < 0) break;
      up[pick] = true;
      shown.push(p.holeCards[pick]);
    }
    cards.push({ seat: i, up: shown, down: 0 });
  }
  log(s, { kind: 'deal', street: streetName, cards });
}

/** Pass the Trash: everyone has picked, so the cards move to the next player still in, on the left. */
function doPass(s: GameState) {
  const h = s.hand!;
  const picks = h.passPicks ?? [];
  const moving = s.seats.map((p, i) => (inHand(p) ? (picks[i] ?? []).map((k) => p.holeCards[k]) : []));
  s.seats.forEach((p, i) => {
    const out = picks[i];
    if (!out?.length || !inHand(p)) return;
    p.holeCards = p.holeCards.filter((_, k) => !out.includes(k));
    if (p.faceUp) p.faceUp = p.faceUp.filter((_, k) => !out.includes(k));
  });
  s.seats.forEach((p, i) => {
    if (!moving[i].length) return;
    const to = s.seats[nextSeat(s, i, inHand)];
    to.holeCards.push(...moving[i]);
    if (to.faceUp) to.faceUp.push(...moving[i].map(() => false));
  });
  delete h.passPicks;
}

function startStreetBetting(s: GameState, variant: PokerVariant): GameState {
  const h = s.hand!;
  h.phase = 'betting';
  // If fewer than two players can still bet, nobody acts on this street.
  const canBet = s.seats.filter((p) => p.status === 'active').length;
  const next = canBet >= 2 ? firstToAct(s, variant) : -1;
  h.toAct = next === -1 ? null : next;
  return settle(s);
}

export interface DrawTurn {
  seat: number;
  /** Most cards they may pick. */
  maxDiscard: number;
  /** Fewest cards they must pick (0 in draw games; exactly maxDiscard when throwing away or passing). */
  minDiscard: number;
  /** 'draw': swap for new cards. 'discard': throw away for nothing. 'pass': give to `passTo`. */
  mode: 'draw' | 'discard' | 'pass';
  /** Pass the Trash: the seat that gets the cards. */
  passTo?: number;
}

/** Whose turn it is to pick cards (swap, throw away or pass), and how many. */
export function getDrawTurn(s: GameState): DrawTurn | null {
  const h = s.hand;
  if (!h || h.phase !== 'draw' || h.drawToAct === null || h.drawToAct === undefined) return null;
  const street = getVariant(s.config.variantId).streets[h.streetIndex];
  const mode = h.drawMode ?? 'draw';
  const max = h.drawCount ?? street.draw ?? 0;
  const seat = h.drawToAct;
  return {
    seat,
    maxDiscard: max,
    minDiscard: mode === 'draw' ? 0 : max,
    mode,
    ...(mode === 'pass' ? { passTo: nextSeat(s, seat, inHand) } : {}),
  };
}

/**
 * `seatIndex` picks the cards at `discard` (indexes into holeCards): in draw games they
 * are swapped for new ones, in Pineapple thrown away, in Pass the Trash passed left
 * (once everyone has picked, so nobody sees what is coming before choosing).
 */
export function applyDraw(prev: GameState, seatIndex: number, discard: number[]): GameState {
  const turn = getDrawTurn(prev);
  if (!turn) throw new EngineError('No draw expected now');
  if (turn.seat !== seatIndex) throw new EngineError(`Not seat ${seatIndex}'s draw`);
  const unique = [...new Set(discard)];
  const s = clone(prev);
  const h = s.hand!;
  const seat = s.seats[seatIndex];
  const verb = turn.mode === 'pass' ? 'pass' : turn.mode === 'discard' ? 'throw away' : 'swap';
  if (unique.length > turn.maxDiscard) throw new EngineError(`You may ${verb} at most ${turn.maxDiscard} cards`);
  if (unique.length < turn.minDiscard) throw new EngineError(`You must ${verb} ${turn.minDiscard} card${turn.minDiscard === 1 ? '' : 's'}`);
  if (unique.some((k) => !Number.isInteger(k) || k < 0 || k >= seat.holeCards.length)) throw new EngineError('Bad card to discard');
  const keep = seat.holeCards.filter((_, k) => !unique.includes(k));
  const thrown = seat.holeCards.filter((_, k) => unique.includes(k));
  if (turn.mode === 'pass') {
    h.passPicks = h.passPicks ?? s.seats.map(() => null);
    h.passPicks[seatIndex] = unique;
    log(s, { kind: 'draw', seat: seatIndex, count: unique.length, mode: 'pass' });
  } else {
    const fresh = turn.mode === 'draw' ? deal(s, unique.length) : [];
    h.discards = [...(h.discards ?? []), ...thrown];
    if (seat.faceUp) seat.faceUp = [...seat.faceUp.filter((_, k) => !unique.includes(k)), ...fresh.map(() => false)];
    seat.holeCards = [...keep, ...fresh];
    log(s, { kind: 'draw', seat: seatIndex, count: unique.length, ...(turn.mode === 'discard' ? { mode: 'discard' as const } : {}) });
  }
  h.drawQueue = (h.drawQueue ?? []).filter((x) => x !== seatIndex);
  h.drawToAct = h.drawQueue[0] ?? null;
  if (h.drawToAct !== null) return s;
  // Everyone has picked: move on.
  const variant = getVariant(s.config.variantId);
  if (turn.mode === 'discard') return dealStreet(s, variant);
  if (turn.mode === 'pass') {
    doPass(s);
    const next = h.passLeft?.shift();
    if (next) return startCardPhase(s, 'pass', next);
    return afterPasses(s, variant);
  }
  return startStreetBetting(s, variant);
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
  const wild = wildRuleFor(s.config, h);
  const hands: ShowdownHand[] = [];
  s.seats.forEach((p, i) => {
    if (inHand(p))
      hands.push({
        seat: i,
        holeCards: p.holeCards,
        hand: variant.bestHand(p.holeCards, h.board, wild),
        ...(variant.lowHand ? { low: variant.lowHand(p.holeCards, h.board) } : {}),
      });
  });
  if (variant.lowHand) return finishHiLoShowdown(s, hands);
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
      if (variant.lowball) {
        explanation.push(`${name(winners[0])}'s ${winHand.description} beats ${name(l)}'s ${lose.description}: ${variant.explain?.(winHand, lose) ?? 'the lowest hand wins'}`);
      } else if (lose.description === winHand.description) {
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

/** Split `amount` evenly among `winners`; odd chips go to those closest to the dealer's left. */
function payOut(s: GameState, winners: number[], amount: number) {
  const ordered = orderFromDealer(s, winners);
  const share = Math.floor(amount / winners.length);
  let rem = amount - share * winners.length;
  for (const w of ordered) {
    s.seats[w].stack += share + (rem > 0 ? 1 : 0);
    rem--;
  }
}

/**
 * Hi-Lo: each pot is split in half between the best high hand and the best
 * "eight or better" low. If nobody has a qualifying low, the high hand takes it all.
 */
function finishHiLoShowdown(s: GameState, hands: ShowdownHand[]) {
  const h = s.hand!;
  log(s, {
    kind: 'showdown',
    reveals: hands.map((x) => ({
      seat: x.seat,
      cards: x.holeCards,
      description: x.hand.description + (x.low ? ` / ${x.low.description}` : ''),
    })),
  });
  const byseat = new Map(hands.map((x) => [x.seat, x]));
  const pots = computePots(
    s.seats.map((p) => p.totalBet),
    s.seats.map(inHand),
  );
  const name = (i: number) => s.seats[i].name;
  const results: PotResult[] = [];
  const summary: string[] = [];
  pots.forEach((pot, potIndex) => {
    const best = Math.max(...pot.eligible.map((i) => byseat.get(i)!.hand.score));
    const hi = pot.eligible.filter((i) => byseat.get(i)!.hand.score === best);
    const lows = pot.eligible.filter((i) => byseat.get(i)!.low);
    const bestLow = lows.length ? Math.min(...lows.map((i) => byseat.get(i)!.low!.score)) : null;
    const lo = bestLow === null ? [] : lows.filter((i) => byseat.get(i)!.low!.score === bestLow);
    const label = pots.length === 1 ? 'the pot' : potIndex === 0 ? 'the main pot' : `side pot ${potIndex}`;
    const hiHand = byseat.get(hi[0])!.hand;
    const explanation: string[] = [];
    if (lo.length) {
      const loAmount = Math.floor(pot.amount / 2);
      payOut(s, hi, pot.amount - loAmount); // the odd chip goes to the high half
      payOut(s, lo, loAmount);
      const loHand = byseat.get(lo[0])!.low!;
      const scoop = hi.length === 1 && lo.length === 1 && hi[0] === lo[0];
      summary.push(
        scoop
          ? `${name(hi[0])} scoops ${label} ($${pot.amount}): high with ${hiHand.description} and low with ${loHand.description}`
          : `${hi.map(name).join(' and ')} win${hi.length > 1 ? '' : 's'} high ($${pot.amount - loAmount}) with ${hiHand.description}; ${lo.map(name).join(' and ')} win${lo.length > 1 ? '' : 's'} low ($${loAmount}) with ${loHand.description}`,
      );
      explanation.push('The pot is split: half to the best high hand, half to the best low (five different cards, 8 or lower).');
      results.push({ amount: pot.amount, eligible: pot.eligible, winners: [...new Set([...hi, ...lo])], winningHand: hiHand.description, lowWinners: lo, lowHand: loHand.description, explanation });
    } else {
      payOut(s, hi, pot.amount);
      summary.push(
        hi.length > 1
          ? `${hi.map(name).join(' and ')} split ${label} ($${pot.amount}) with ${hiHand.description}`
          : `${name(hi[0])} wins ${label} ($${pot.amount}) with ${hiHand.description} (no qualifying low)`,
      );
      explanation.push('Nobody made a low (five different cards, 8 or lower), so the high hand takes the whole pot.');
      results.push({ amount: pot.amount, eligible: pot.eligible, winners: hi, winningHand: hiHand.description, lowWinners: [], explanation });
    }
    const loAward = lo.length ? { seats: lo, amount: Math.floor(pot.amount / 2), description: byseat.get(lo[0])!.low!.description } : undefined;
    log(s, { kind: 'award', seats: [...new Set([...hi, ...lo])], amount: pot.amount, potIndex, description: hiHand.description, ...(loAward ? { high: hi, low: loAward } : {}) });
  });
  void h;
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
