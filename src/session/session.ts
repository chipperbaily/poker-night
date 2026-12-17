/**
 * A game session: one table plus everything around it (mode, settings,
 * history, learned bot knowledge, chat). Pure functions over plain JSON,
 * so a session can be saved and loaded as-is.
 */
import {
  advance, applyAction, applyDraw, Card, createGame, NewPlayer, GameEvent, GameState, getLegalActions, getVariant, listVariants, getPlayerView, PlayerAction, randomSeed, rebuy, Rng, setSeat, startHand, wildRuleFor, wildAllowed, getWildOption, WildId,
} from '../engine';
import { BotMeta, CoachMove, DecisionReview, emptyModel, handStrength, pickTell, Strength, getCoachAdvice, observeHand, OpponentModel, PlayerStats, reviewDecision } from '../bots';
import { makeBot } from './roster';
import { blindLevelFor } from './tournament';
import { GameSettings, USUAL_BETTING } from './settings';
import { isRankedGame, lineupLevel, rebuyFeeDollars } from './ranked';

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
  /** The game played (older records: the table's starting game). */
  variantId?: string;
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
  /** The hand it was said during or just after. */
  hand?: number;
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
  /** A game you picked for the next hand. */
  nextGame?: string;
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
  const players: NewPlayer[] = [{ id: 'human', name: settings.playerName || 'You', isHuman: true }];
  for (let i = 0; i < settings.opponents; i++) {
    players.push(makeBot(lineupLevel(settings, i + 1) ?? settings.difficulty, players.map((p) => p.name), () => rng.next(), String(i + 1)));
  }
  const model = humanStyle ? { players: { human: structuredClone(humanStyle) } } : emptyModel();
  return tableSession(settings, players, seed, rng, model, settings.opponents);
}

/**
 * A session around any set of players (online tables seat several people).
 * `rng` is the table's own random source, already used to pick the bots.
 */
export function tableSession(settings: GameSettings, players: NewPlayer[], seed: number, rng: Rng, model: OpponentModel, botCounter: number): GameSession {
  const game = createGame(
    {
      variantId: settings.variantId,
      bettingId: settings.bettingId,
      smallBlind: settings.smallBlind,
      bigBlind: settings.bigBlind,
      ante: anteFor(settings.variantId, settings.bigBlind),
      startingStack: settings.startingStack,
      wild: wildFor(settings, settings.variantId),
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
    model,
    history: [],
    chat: [],
    status: 'playing',
    rebuys: 0,
    buyIns: settings.startingStack,
    tableRngState: rng.state,
    botCounter,
  };
}

/** Stud has no blinds: everyone antes about a tenth of a small bet instead. */
/** The wild cards a game is played with under these settings. */
export function wildFor(settings: GameSettings, variantId: string): WildId {
  const w = settings.wild ?? 'none';
  return wildAllowed(w, variantId) ? w : 'none';
}

function anteFor(variantId: string, bigBlind: number): number {
  return getVariant(variantId).forcedBets === 'bring-in' ? Math.max(1, Math.round(bigBlind / 10)) : 0;
}

/** The games used by rotation and dealer's choice. Unless you pick, that is the classic games (fun variations are opt-in). */
export function mixGames(settings: GameSettings): string[] {
  const all = listVariants().map((v) => v.id);
  const picked = (settings.mixGames ?? []).filter((id) => all.includes(id));
  return picked.length ? picked : listVariants().filter((v) => !v.fun).map((v) => v.id);
}

/** The betting a game is played with at this table: your pick for your starting game, the usual one otherwise. */
export function bettingFor(settings: GameSettings, variantId: string): string {
  return variantId === settings.variantId ? settings.bettingId : USUAL_BETTING[variantId] ?? 'no-limit';
}

export function gameLabel(variantId: string, bettingId: string): string {
  return `${getVariant(variantId).name} (${bettingId.replace('-', ' ')})`;
}

/** Pick (or clear, with null) the game for the next hand. It takes effect when the next hand is dealt. */
export function queueNextGame(prev: GameSession, variantId: string | null): GameSession {
  // Ranked tables play the classic games only.
  if (variantId && prev.settings.play === 'ranked' && !isRankedGame(variantId)) return prev;
  const s = { ...prev };
  if (!variantId || (variantId === prev.game.config.variantId && !handInProgress(prev))) delete s.nextGame;
  else s.nextGame = variantId;
  return s;
}

/** Who deals the next hand (the next seat with chips after the last dealer). */
export function nextDealerSeat(game: GameState): number {
  const n = game.seats.length;
  for (let k = 1; k <= n; k++) {
    const i = (Math.max(game.lastDealer, -1) + k + n) % n;
    if (game.seats[i].stack > 0 && !game.seats[i].meta?.left) return i;
  }
  return 0;
}

/**
 * The game for the next hand: your pick if you made one, then the table's rule
 * (a new game every orbit, or whoever deals chooses).
 */
function chooseGame(s: GameSession, game: GameState, rng: Rng): { variantId: string; note?: string } {
  const cur = game.config.variantId;
  if (s.nextGame) return { variantId: s.nextGame, note: 'You picked' };
  const mode = s.settings.gameSwitch ?? 'fixed';
  if (mode === 'fixed' || game.handsPlayed === 0) return { variantId: cur };
  const list = mixGames(s.settings);
  if (mode === 'rotate') {
    const orbit = game.seats.filter((p) => p.stack > 0 && !p.meta?.left).length;
    if (game.handsPlayed % Math.max(2, orbit) !== 0 && list.includes(cur)) return { variantId: cur };
    return { variantId: list[(list.indexOf(cur) + 1) % list.length], note: 'New orbit' };
  }
  // Dealer's choice: a bot dealer sometimes sticks with the game, otherwise calls one. You choose when you deal.
  const dealer = game.seats[nextDealerSeat(game)];
  if (dealer.isHuman) return { variantId: cur };
  const pick = rng.next() < 0.35 && list.includes(cur) ? cur : list[Math.floor(rng.next() * list.length)];
  return { variantId: pick, note: `${dealer.name} deals and calls` };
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
      const bot = makeBot(lineupLevel(settings, i) ?? settings.difficulty, game.seats.map((p) => p.name), () => rng.next(), String(s.botCounter));
      game = setSeat(game, i, bot);
      s = addChat(s, null, 'Dealer', `${bot.name} joins the table with $${settings.startingStack}.`);
    }
  });

  // Settings changed during play take effect here, at the start of the next hand.
  if (settings.lineup?.length) {
    // A ranked lineup: every seat keeps its set level.
  } else if (settings.difficulty !== 'mixed') {
    const level = settings.difficulty;
    if (game.seats.some((p) => !p.isHuman && p.meta && (p.meta as BotMeta).difficulty !== level)) {
      game = { ...game, seats: game.seats.map((p) => (p.isHuman || !p.meta ? p : { ...p, meta: { ...p.meta, difficulty: level } })) };
      s = addChat(s, null, 'Dealer', `The bots now play at ${level[0].toUpperCase()}${level.slice(1)} level.`);
    }
  } else {
    const bots = game.seats.filter((p) => !p.isHuman && p.meta);
    if (bots.length > 1 && bots.every((p) => (p.meta as BotMeta).difficulty === (bots[0].meta as BotMeta).difficulty)) {
      const levels = ['easy', 'medium', 'hard'] as const;
      game = { ...game, seats: game.seats.map((p) => (p.isHuman || !p.meta ? p : { ...p, meta: { ...p.meta, difficulty: levels[Math.floor(rng.next() * 3)] } })) };
      s = addChat(s, null, 'Dealer', 'The bots are now a mix of levels.');
    }
  }
  if (settings.mode === 'cash' && (settings.bigBlind !== game.config.bigBlind || settings.smallBlind !== game.config.smallBlind)) {
    game = { ...game, config: { ...game.config, smallBlind: settings.smallBlind, bigBlind: settings.bigBlind, ante: anteFor(game.config.variantId, settings.bigBlind) } };
    s = addChat(s, null, 'Dealer', `Stakes are now $${settings.smallBlind}/$${settings.bigBlind}.`);
  }

  if (settings.mode === 'tournament') {
    const lvl = blindLevelFor(game.handsPlayed + 1, settings.handsPerLevel, settings.smallBlind, settings.bigBlind);
    if (lvl.bigBlind !== game.config.bigBlind) {
      game = { ...game, config: { ...game.config, smallBlind: lvl.smallBlind, bigBlind: lvl.bigBlind, ante: anteFor(game.config.variantId, lvl.bigBlind) } };
      s = addChat(s, null, 'Dealer', `Blinds go up to $${lvl.smallBlind}/$${lvl.bigBlind} (level ${lvl.level}).`);
    }
  }
  const choice = chooseGame(s, game, rng);
  delete s.nextGame;
  const bettingId = bettingFor(settings, choice.variantId);
  if (choice.variantId !== game.config.variantId || bettingId !== game.config.bettingId) {
    game = { ...game, config: { ...game.config, variantId: choice.variantId, bettingId, ante: anteFor(choice.variantId, game.config.bigBlind) } };
    s = addChat(s, null, 'Dealer', `${choice.note ? `${choice.note}: ` : 'Next game: '}${gameLabel(choice.variantId, bettingId)}.`);
  } else if (choice.note && choice.note !== 'You picked' && (settings.gameSwitch ?? 'fixed') === 'dealer') {
    s = addChat(s, null, 'Dealer', `${choice.note} ${getVariant(choice.variantId).name} again.`);
  }
  const wild = wildFor(settings, game.config.variantId);
  if (wild !== (game.config.wild ?? 'none')) {
    game = { ...game, config: { ...game.config, wild } };
    s = addChat(s, null, 'Dealer', wild === 'none' ? 'No wild cards this hand.' : `${getWildOption(wild).name} from now on.`);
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
  if (prev.game.seats[seat]?.isHuman) s.pendingDecisions = [...(prev.pendingDecisions ?? []), ...reviewHumanAction(prev, seat, action)];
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
function reviewHumanAction(prev: GameSession, seat: number, action: PlayerAction): DecisionReview[] {
  try {
    const legal = getLegalActions(prev.game);
    const h = prev.game.hand;
    if (!legal || !h || legal.seat !== seat) return [];
    const advice = getCoachAdvice(getPlayerView(prev.game, seat), seat, legal, prev.model, 800);
    const move: CoachMove = action.type === 'raise' ? (legal.isOpeningBet ? 'bet' : 'raise') : action.type;
    const { verdict, tip, leak } = reviewDecision(advice, move);
    const { equity, potOdds, raiseTo, close, reason, callAmount } = advice;
    // Online tables have several people; reviews for anyone but seat 0 say whose they are.
    return [{ ...(seat !== HUMAN_SEAT ? { seat } : {}), eventIndex: h.events.length, street: h.street, move, advice: { equity, potOdds, move: advice.move, raiseTo, close, reason, callAmount }, verdict, tip, ...(leak ? { leak } : {}) }];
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
  const strength = handStrength(prev.game.config.variantId, p.holeCards, h.board, h.streetIndex, wildRuleFor(prev.game.config, h));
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
        holeCards: p.isHuman || revealed.has(i) ? h.startStacks[i] > 0 ? p.holeCards : [] : [],
        net: r.netChange[i],
      }))
      .filter((p) => h.startStacks[p.seat] > 0),
    events: h.events,
    summary: r.summary,
    explanations: r.pots.flatMap((p) => p.explanation),
    blinds: `$${s.game.config.smallBlind}/$${s.game.config.bigBlind}`,
    variantId: s.game.config.variantId,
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
/**
 * Cash game: top the human back up to the starting stack. Ranked rebuys after
 * the week's first cost extra (`weekRebuys`: rebuys already made this week),
 * which counts against your result like a bigger buy-in.
 */
export function rebuyHuman(prev: GameSession, weekRebuys?: number): GameSession {
  if (prev.settings.mode !== 'cash' || handInProgress(prev)) return prev;
  const amount = prev.settings.startingStack - prev.game.seats[HUMAN_SEAT].stack;
  if (amount <= 0) return prev;
  const fee = prev.settings.play === 'ranked' ? rebuyFeeDollars((weekRebuys ?? prev.rebuys) + 1) : 0;
  const name = prev.game.seats[HUMAN_SEAT].name;
  return {
    ...addChat(prev, null, 'Dealer', fee ? `${name} rebuys for $${amount} (+$${fee} rebuy fee).` : `${name} rebuys for $${amount}.`),
    game: rebuy(prev.game, HUMAN_SEAT, amount),
    status: 'playing',
    rebuys: prev.rebuys + 1,
    buyIns: (prev.buyIns ?? prev.settings.startingStack * (1 + prev.rebuys)) + amount + fee,
  };
}

export function addChat(s: GameSession, seat: number | null, speaker: string, text: string): GameSession {
  return { ...s, chat: [...s.chat, { at: Date.now(), seat, speaker, text, hand: s.game.hand?.number }].slice(-MAX_CHAT) };
}

/** Seats still at the table (bots that left are hidden). */
export function visibleSeats(s: GameSession): number[] {
  return s.game.seats.flatMap((p, i) => (p.meta?.left && p.stack === 0 ? [] : [i]));
}
