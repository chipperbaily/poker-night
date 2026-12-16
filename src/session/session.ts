/**
 * A game session: one table plus everything around it (mode, settings,
 * history, learned bot knowledge, chat). Pure functions over plain JSON,
 * so a session can be saved and loaded as-is.
 */
import {
  advance, applyAction, applyDraw, Card, createGame, GameEvent, GameState, getLegalActions, getPlayerView, PlayerAction, randomSeed, rebuy, Rng, setSeat, startHand,
} from '../engine';
import { BotMeta, CoachMove, DecisionReview, emptyModel, handStrength, pickTell, Strength, getCoachAdvice, observeHand, OpponentModel, PlayerStats, reviewDecision } from '../bots';
import { makeBot } from './roster';
import { blindLevelFor } from './tournament';
import { GameSettings } from './settings';

export const HUMAN_SEAT = 0;

export interface HandRecord {
  number: number;
  dealerSeat: number;
  board: Card[];
  players: { seat: number; name: string; holeCards: Card[]; net: number }[];
  events: GameEvent[];
  summary: string[];
  explanations: string[];
  blinds: string;
  /** The coach's look at each of your decisions (hands played since reviews were added). */
  decisions?: DecisionReview[];
  /** The table right after the deal, so the hand can be replayed on the table (recent hands only). */
  start?: GameState;
}

/** A tell a bot showed while betting. `truth` stays hidden from the UI until cards are shown. */
export interface TellEvent {
  hand: number;
  eventIndex: number;
  seat: number;
  cue: string;
  truth: Strength;
}

export interface ChatLine {
  at: number;
  speaker: string;
  seat: number | null; // null = system/dealer
  text: string;
}

export type SessionStatus = 'playing' | 'busted' | 'won' | 'lost';

export interface GameSession {
  schemaVersion: 1;
  id: string;
  createdAt: number;
  updatedAt: number;
  settings: GameSettings;
  game: GameState;
  model: OpponentModel;
  history: HandRecord[];
  /** Reviews of your decisions in the hand being played; moved into its HandRecord at the end. */
  pendingDecisions?: DecisionReview[];
  /** Tells shown in the current hand. */
  tells?: TellEvent[];
  /** The current hand right after the deal (copied into its HandRecord). */
  handStart?: GameState;
  chat: ChatLine[];
  status: SessionStatus;
  rebuys: number;
  /** Total chips the human has bought in for (start + rebuys). Older saves may lack it. */
  buyIns?: number;
  /** For bot creation (names, personalities). Separate from the deck RNG. */
  tableRngState: number;
  botCounter: number;
}

const MAX_HISTORY = 100;
const REPLAY_KEEP = 20;
const MAX_CHAT = 200;

/**
 * @param humanStyle what the bots learned about you in earlier games, so they
 * remember how you play.
 */
export function createSession(settings: GameSettings, seed = randomSeed(), humanStyle?: PlayerStats | null): GameSession {
  const rng = new Rng(seed ^ 0x5bd1e995);
  const players = [{ id: 'human', name: settings.playerName || 'You', isHuman: true }];
  for (let i = 0; i < settings.opponents; i++) {
    players.push(makeBot(settings.difficulty, players.map((p) => p.name), () => rng.next(), String(i + 1)));
  }
  const game = createGame(
    {
      variantId: settings.variantId,
      bettingId: settings.bettingId,
      smallBlind: settings.smallBlind,
      bigBlind: settings.bigBlind,
      // Stud has no blinds: everyone antes about a tenth of a small bet instead.
      ante: settings.variantId === 'stud' ? Math.max(1, Math.round(settings.bigBlind / 10)) : 0,
      startingStack: settings.startingStack,
    },
    players,
    seed,
  );
  const now = Date.now();
  return {
    schemaVersion: 1,
    id: `g${now.toString(36)}${Math.floor(rng.next() * 1e6).toString(36)}`,
    createdAt: now,
    updatedAt: now,
    settings: { ...settings },
    game,
    model: humanStyle ? { players: { human: structuredClone(humanStyle) } } : emptyModel(),
    history: [],
    chat: [],
    status: 'playing',
    rebuys: 0,
    buyIns: settings.startingStack,
    tableRngState: rng.state,
    botCounter: settings.opponents,
  };
}

export function handInProgress(s: GameSession): boolean {
  return !!s.game.hand && s.game.hand.phase !== 'complete';
}

/** Deal the next hand, handling busted bots and tournament blinds first. */
export function nextHand(prev: GameSession): GameSession {
  if (prev.status !== 'playing' || handInProgress(prev)) return prev;
  let s: GameSession = { ...prev };
  let game = s.game;
  const { settings } = s;
  const rng = new Rng(s.tableRngState);

  // Busted bots: replace (cash + replace policy) or leave the table.
  game.seats.forEach((seat, i) => {
    if (seat.isHuman || seat.stack > 0) return;
    if (seat.meta?.left) return;
    const leaving = settings.mode === 'tournament' || settings.bustPolicy === 'leave';
    s = addChat(s, null, 'Dealer', `${seat.name} is out of chips and ${leaving ? 'leaves the table' : 'leaves. A new player sits down'}.`);
    if (leaving) {
      game = { ...game, seats: game.seats.map((p, j) => (j === i ? { ...p, meta: { ...p.meta, left: true } } : p)) };
    } else {
      s.botCounter += 1;
      const bot = makeBot(settings.difficulty, game.seats.map((p) => p.name), () => rng.next(), String(s.botCounter));
      game = setSeat(game, i, bot);
      s = addChat(s, null, 'Dealer', `${bot.name} joins the table with $${settings.startingStack}.`);
    }
  });

  if (settings.mode === 'tournament') {
    const lvl = blindLevelFor(game.handsPlayed + 1, settings.handsPerLevel, settings.smallBlind, settings.bigBlind);
    if (lvl.bigBlind !== game.config.bigBlind) {
      game = { ...game, config: { ...game.config, smallBlind: lvl.smallBlind, bigBlind: lvl.bigBlind } };
      s = addChat(s, null, 'Dealer', `Blinds go up to $${lvl.smallBlind}/$${lvl.bigBlind} (level ${lvl.level}).`);
    }
  }
  s.tableRngState = rng.state;
  s.game = startHand(game);
  s.handStart = s.game;
  s.pendingDecisions = [];
  s.tells = [];
  s.updatedAt = Date.now();
  return s;
}

/** Apply an action for whoever is to act, then wrap up the hand if it ended. */
export function act(prev: GameSession, seat: number, action: PlayerAction): GameSession {
  const game = applyAction(prev.game, seat, action);
  let s: GameSession = { ...prev, game, updatedAt: Date.now() };
  if (seat === HUMAN_SEAT) s.pendingDecisions = [...(prev.pendingDecisions ?? []), ...reviewHumanAction(prev, action)];
  else if (action.type === 'raise') {
    const t = tellFor(prev, seat);
    if (t) s.tells = [...(prev.tells ?? []), t];
  }
  if (game.hand?.phase === 'complete') s = finishHand(s);
  return s;
}

/** Five Card Draw: swap the cards at `discard` (indexes into the player's cards). */
export function drawCards(prev: GameSession, seat: number, discard: number[]): GameSession {
  const game = applyDraw(prev.game, seat, discard);
  let s: GameSession = { ...prev, game, updatedAt: Date.now() };
  if (game.hand?.phase === 'complete') s = finishHand(s);
  return s;
}

/** Continue after the pause at the end of a betting round. */
export function advanceHand(prev: GameSession): GameSession {
  if (prev.game.hand?.phase !== 'street-end') return prev;
  let s: GameSession = { ...prev, game: advance(prev.game), updatedAt: Date.now() };
  if (s.game.hand?.phase === 'complete') s = finishHand(s);
  return s;
}

/**
 * The coach's review of one of your decisions, worked out from your own view
 * of the table just before you acted. Never throws: a review is optional.
 */
function reviewHumanAction(prev: GameSession, action: PlayerAction): DecisionReview[] {
  try {
    const legal = getLegalActions(prev.game);
    const h = prev.game.hand;
    if (!legal || !h || legal.seat !== HUMAN_SEAT) return [];
    const advice = getCoachAdvice(getPlayerView(prev.game, HUMAN_SEAT), HUMAN_SEAT, legal, prev.model, 800);
    const move: CoachMove = action.type === 'raise' ? (legal.isOpeningBet ? 'bet' : 'raise') : action.type;
    const { verdict, tip } = reviewDecision(advice, move);
    const { equity, potOdds, raiseTo, close, reason, callAmount } = advice;
    return [{ eventIndex: h.events.length, street: h.street, move, advice: { equity, potOdds, move: advice.move, raiseTo, close, reason, callAmount }, verdict, tip }];
  } catch {
    return [];
  }
}

/** Maybe a tell from the bot betting now (see bots/tells.ts). */
function tellFor(prev: GameSession, seat: number): TellEvent | null {
  const h = prev.game.hand;
  const p = prev.game.seats[seat];
  const meta = p?.meta as BotMeta | undefined;
  if (!h || !meta) return null;
  const strength = handStrength(prev.game.config.variantId, p.holeCards, h.board, h.streetIndex);
  // A small deterministic roll, so replays of a saved game show the same tells.
  let x = (h.number * 7919 + h.events.length * 104729 + seat * 31) >>> 0;
  const roll = () => {
    x = (Math.imul(x ^ (x >>> 15), 2246822519) + 0x9e3779b9) >>> 0;
    return x / 4294967296;
  };
  const cue = pickTell(meta.castId, meta.difficulty, strength, roll);
  return cue && strength ? { hand: h.number, eventIndex: h.events.length, seat, cue: cue.id, truth: strength } : null;
}

function finishHand(prev: GameSession): GameSession {
  const s = { ...prev };
  const h = s.game.hand!;
  const r = h.result!;
  s.model = observeHand(s.model, s.game.seats.map((p) => p.id), h.events, r);
  const revealed = new Set(r.hands.map((x) => x.seat));
  const record: HandRecord = {
    number: h.number,
    dealerSeat: h.dealerSeat,
    board: h.board,
    players: s.game.seats
      .map((p, i) => ({
        seat: i,
        name: p.name,
        holeCards: i === HUMAN_SEAT || revealed.has(i) ? h.startStacks[i] > 0 ? p.holeCards : [] : [],
        net: r.netChange[i],
      }))
      .filter((p) => h.startStacks[p.seat] > 0),
    events: h.events,
    summary: r.summary,
    explanations: r.pots.flatMap((p) => p.explanation),
    blinds: `$${s.game.config.smallBlind}/$${s.game.config.bigBlind}`,
    decisions: s.pendingDecisions ?? [],
    start: s.handStart?.hand?.number === h.number ? s.handStart : undefined,
  };
  s.pendingDecisions = [];
  // Keep replay snapshots for the last few hands only, so saves stay small.
  s.history = [...s.history, record].slice(-MAX_HISTORY).map((r, i, all) => (i < all.length - REPLAY_KEEP && r.start ? { ...r, start: undefined } : r));

  const human = s.game.seats[HUMAN_SEAT];
  const botsLeft = s.game.seats.filter((p, i) => i !== HUMAN_SEAT && p.stack > 0).length;
  if (human.stack === 0) s.status = s.settings.mode === 'tournament' ? 'lost' : 'busted';
  else if (botsLeft === 0 && (s.settings.mode === 'tournament' || s.settings.bustPolicy === 'leave')) s.status = 'won';
  return s;
}

/** Cash game: top the human back up to the starting stack. */
export function rebuyHuman(prev: GameSession): GameSession {
  if (prev.settings.mode !== 'cash' || handInProgress(prev)) return prev;
  const amount = prev.settings.startingStack - prev.game.seats[HUMAN_SEAT].stack;
  if (amount <= 0) return prev;
  return {
    ...addChat(prev, null, 'Dealer', `${prev.game.seats[HUMAN_SEAT].name} rebuys for $${amount}.`),
    game: rebuy(prev.game, HUMAN_SEAT, amount),
    status: 'playing',
    rebuys: prev.rebuys + 1,
    buyIns: (prev.buyIns ?? prev.settings.startingStack * (1 + prev.rebuys)) + amount,
  };
}

export function addChat(s: GameSession, seat: number | null, speaker: string, text: string): GameSession {
  return { ...s, chat: [...s.chat, { at: Date.now(), seat, speaker, text }].slice(-MAX_CHAT) };
}

/** Seats still at the table (bots that left are hidden). */
export function visibleSeats(s: GameSession): number[] {
  return s.game.seats.flatMap((p, i) => (p.meta?.left && p.stack === 0 ? [] : [i]));
}
