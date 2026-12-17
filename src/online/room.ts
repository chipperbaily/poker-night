/**
 * One online room: the players, the real table, and the clock that keeps
 * the game moving (bot turns, time limits, pauses, the next deal).
 *
 * It knows nothing about WebSockets or Cloudflare: the server hands it a
 * clock, a way to send messages and a way to save. That keeps it testable.
 * The deck and everyone's cards live only here; players get `seatView`.
 */
import { NewPlayer, getDrawTurn, getLegalActions, getVariant, listBettingStructures, listVariants, newSeat, rebuy as engineRebuy, Rng, setSeat, wildAllowed, WILD_OPTIONS, WildId } from '../engine';
import { emptyModel, getBotAction, getBotDraw } from '../bots';
import {
  act, addChat, advanceHand, BOT_SPEEDS, DEFAULT_SETTINGS, drawCards, GameSession, GameSettings, gameLabel, handInProgress, makeBot, nextHand, queueNextGame, rankedSettings, tableSession,
} from '../session';
import { cleanName, ClientMsg, Standing, DEFAULT_TURN_SECONDS, LIVE_SETTINGS, MAX_SEATS, RoomInfo, RoomSummary, ServerMsg, TURN_CHOICES } from './protocol';
import { seatMapper, seatView } from './view';

export interface RoomPlayer {
  id: string;
  /** Secret the player's browser keeps, to come back to the same seat. Never sent to others. */
  token: string;
  name: string;
  /** Seat in the real table, or null until seated. */
  seat: number | null;
  buyIns: number;
  rebuys: number;
  /** Cash games: top up before the next hand. */
  rebuyNext?: boolean;
  /** Leaving (or removed by the host): a bot takes the seat before the next hand. */
  leaving?: boolean;
  /** Time-outs in a row; reset when the player acts. */
  timeouts: number;
  /** Solo rating they brought, shown as a rank badge. */
  rating?: number;
}

export interface RoomData {
  code: string;
  createdAt: number;
  lastActive: number;
  hostId: string;
  settings: GameSettings;
  turnSeconds: number;
  players: RoomPlayer[];
  /** Tokens of players the host removed; they can't come back. */
  banned: string[];
  session: GameSession | null;
  /** How everyone has done in the games finished here (older rooms may not have these). */
  standings?: Standing[];
  gamesPlayed?: number;
  /** The current game has been added to the standings. */
  tallied?: boolean;
}

export interface RoomDeps {
  now(): number;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
  send(playerId: string, msg: ServerMsg): void;
  save(data: RoomData): void;
  /** Uniform in [0, 1). Use a secure source on the server. */
  random(): number;
}

/** How long a disconnected player gets before the game checks or folds for them. */
export const AWAY_MS = 6000;
/** How long the room owner can be away before someone who's here takes over. */
export const OWNER_AWAY_MS = 30_000;
/** Pause between hands, unless everyone presses Next sooner. */
export const NEXT_HAND_MS = 7000;
/** How long an emote shows over a seat. */
export const EMOTE_MS = 3500;
const FIRST_HAND_MS = 1200;
const MIN_BOT_MS = 350;
/** Online history is kept shorter than at home. */
const ROOM_HISTORY = 40;

export function createRoomData(code: string, settings: GameSettings, turnSeconds: number, host: { token: string; name: string; id: string }, now: number): RoomData {
  const s = cleanSettings(settings);
  return {
    code,
    createdAt: now,
    lastActive: now,
    hostId: host.id,
    settings: s,
    turnSeconds: cleanTurn(turnSeconds),
    players: [{ id: host.id, token: host.token, name: cleanName(host.name), seat: null, buyIns: 0, rebuys: 0, timeouts: 0 }],
    banned: [],
    session: null,
  };
}

/** Settings from a player, checked and clamped so a bad value can't break the table. */
export function cleanSettings(raw: Partial<GameSettings>): GameSettings {
  const s = cleanCasual(raw);
  // Ranked rooms: classic games, $5/$10, $1,000, usual betting, no wild cards. The owner still picks seats and bot level.
  return raw.play === 'ranked' ? rankedSettings({ ...s, lineup: undefined }, 0, true) : { ...s, play: 'casual' };
}

function cleanCasual(raw: Partial<GameSettings>): GameSettings {
  const d = DEFAULT_SETTINGS;
  const int = (v: unknown, lo: number, hi: number, def: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : def);
  const variants = listVariants().map((v) => v.id);
  const variantId = typeof raw.variantId === 'string' && variants.includes(raw.variantId) ? raw.variantId : d.variantId;
  const bettingId = typeof raw.bettingId === 'string' && listBettingStructures().some((b) => b.id === raw.bettingId) ? raw.bettingId : d.bettingId;
  const bigBlind = int(raw.bigBlind, 2, 100000, d.bigBlind);
  const smallBlind = int(raw.smallBlind, 1, bigBlind, Math.max(1, Math.floor(bigBlind / 2)));
  const wild = WILD_OPTIONS.some((w) => w.id === raw.wild) ? (raw.wild as WildId) : 'none';
  return {
    playerName: 'Host',
    opponents: int(raw.opponents, 1, MAX_SEATS - 1, d.opponents),
    difficulty: ['easy', 'medium', 'hard', 'mixed'].includes(raw.difficulty as string) ? raw.difficulty! : d.difficulty,
    mode: raw.mode === 'tournament' ? 'tournament' : 'cash',
    bettingId,
    variantId,
    startingStack: int(raw.startingStack, bigBlind * 10, 10_000_000, Math.max(d.startingStack, bigBlind * 10)),
    smallBlind,
    bigBlind,
    bustPolicy: raw.bustPolicy === 'leave' ? 'leave' : 'replace',
    handsPerLevel: int(raw.handsPerLevel, 3, 100, d.handsPerLevel),
    botDelayMs: BOT_SPEEDS.some((b) => b.ms === raw.botDelayMs) ? raw.botDelayMs! : d.botDelayMs,
    // Online tables always deal on their own.
    autoDeal: true,
    gameSwitch: raw.gameSwitch === 'rotate' || raw.gameSwitch === 'dealer' ? raw.gameSwitch : 'fixed',
    mixGames: Array.isArray(raw.mixGames) ? raw.mixGames.filter((v) => variants.includes(v)) : [],
    wild: wildAllowed(wild, variantId) || raw.gameSwitch !== 'fixed' ? wild : 'none',
  };
}

function cleanTurn(t: unknown): number {
  return (TURN_CHOICES as readonly unknown[]).includes(t) ? (t as number) : DEFAULT_TURN_SECONDS;
}

export class Room {
  private timer: unknown = null;
  /** Bumped on every change, so a slow bot answer for an old state is dropped. */
  private version = 0;
  private connected = new Set<string>();
  private turn: { seat: number; deadline: number | null } | null = null;
  private nextDealAt: number | null = null;
  private ready = new Set<string>();
  /** The finished-hands list each player was last sent, so it's only resent when it changes. */
  private sentHistory = new Map<string, string>();
  /** Paused by the only person in the room. Ends as soon as someone else joins. */
  private paused = false;
  /** Each player's latest emote. */
  private emotes = new Map<string, { emote: string; at: number }>();
  /** When the owner's connection dropped. */
  private ownerAwaySince: number | null = null;

  constructor(public data: RoomData, private deps: RoomDeps) {}

  // ------------------------------------------------------------ people

  summary(): RoomSummary {
    const humans = this.data.players.length;
    return {
      code: this.data.code,
      started: !!this.data.session,
      players: humans,
      game: `${this.data.settings.play === 'ranked' ? '🏆 ' : ''}${gameLabel(this.data.settings.variantId, this.data.settings.bettingId)}`,
      full: !this.canSeatNewcomer(),
    };
  }

  /** A player says hello (new or coming back). Returns their id, or an error to show them. */
  join(token: string, name: string, rating?: number): { id: string } | { error: string } {
    if (this.data.banned.includes(token)) return { error: 'The room owner removed you from this room.' };
    const known = this.data.players.find((p) => p.token === token);
    if (known) {
      if (rating !== undefined) known.rating = rating;
      if (known.leaving && known.seat === null) known.leaving = false;
      return { id: known.id };
    }
    if (!this.canSeatNewcomer()) return { error: this.data.session && this.data.settings.mode === 'tournament' ? 'This tournament has already started.' : 'This table is full.' };
    const id = this.newId();
    const clean = this.uniqueName(cleanName(name));
    this.data.players.push({ id, token, name: clean, seat: null, buyIns: 0, rebuys: 0, timeouts: 0, ...(rating !== undefined ? { rating } : {}) });
    if (this.paused) {
      this.paused = false;
      this.chat('Play resumes: someone joined.');
    }
    if (this.data.session) this.chat(`${clean} joined the room and sits in next hand.`);
    return { id };
  }

  connect(id: string): void {
    this.connected.add(id);
    this.checkOwner();
    // A new connection has nothing yet: send it everything.
    this.sentHistory.delete(id);
    this.touch();
    this.changed(false);
  }

  disconnect(id: string): void {
    this.connected.delete(id);
    this.checkOwner();
    this.changed(false);
  }

  get anyoneHere(): boolean {
    return this.connected.size > 0;
  }

  /** Only one person (everyone else is a bot): they may pause the table. */
  private get solo(): boolean {
    return this.data.players.filter((p) => !p.leaving).length === 1;
  }

  private canSeatNewcomer(): boolean {
    const s = this.data.session;
    if (!s) return this.data.players.length < MAX_SEATS;
    if (this.data.settings.mode === 'tournament') return false;
    const humans = this.data.players.filter((p) => !p.leaving).length;
    return humans < MAX_SEATS;
  }

  private uniqueName(name: string, self?: RoomPlayer): string {
    const mine = self?.seat ?? -1;
    const taken = new Set([
      ...this.data.players.filter((p) => p !== self).map((p) => p.name.toLowerCase()),
      ...(this.data.session?.game.seats.filter((_, i) => i !== mine).map((p) => p.name.toLowerCase()) ?? []),
    ]);
    if (!taken.has(name.toLowerCase())) return name;
    for (let k = 2; ; k++) if (!taken.has(`${name} ${k}`.toLowerCase())) return `${name} ${k}`;
  }

  private newId(): string {
    let id = '';
    do id = Math.floor(this.deps.random() * 36 ** 6).toString(36).padStart(6, '0');
    while (this.data.players.some((p) => p.id === id));
    return id;
  }

  private player(id: string): RoomPlayer | undefined {
    return this.data.players.find((p) => p.id === id);
  }

  private bySeat(seat: number): RoomPlayer | undefined {
    return this.data.players.find((p) => p.seat === seat);
  }

  // ------------------------------------------------------------ messages

  handle(id: string, msg: ClientMsg): void {
    const p = this.player(id);
    if (!p) return;
    this.touch();
    const ownerBefore = this.data.hostId;
    this.checkOwner();
    if (this.data.hostId !== ownerBefore) this.changed(true);
    const isHost = id === this.data.hostId;
    const s = this.data.session;
    try {
      switch (msg.t) {
        case 'ping':
          return this.deps.send(id, { t: 'pong' });
        case 'start':
          if (!isHost) return this.err(id, 'Only the room owner can start the game.');
          if (!s) this.start();
          return;
        case 'settings':
          if (!isHost) return this.err(id, 'Only the room owner can change the game and table.');
          return this.updateSettings(msg.patch, msg.turnSeconds);
        case 'pick-game':
          if (!isHost || !s) return;
          if (msg.variantId !== null && !listVariants().some((v) => v.id === msg.variantId)) return;
          return this.update(queueNextGame(s, msg.variantId));
        case 'kick': {
          if (!isHost || msg.playerId === id) return;
          const target = this.player(msg.playerId);
          if (!target) return;
          this.data.banned.push(target.token);
          this.chat(`The room owner removed ${target.name}.`);
          this.leave(target);
          this.deps.send(target.id, { t: 'error', message: 'The room owner removed you from this room.', fatal: true });
          return this.changed(true);
        }
        case 'leave':
          if (s) this.chat(`${p.name} left the room.`);
          this.leave(p);
          return this.changed(true);
        case 'rename': {
          const name = this.uniqueName(msg.name, p);
          if (name === p.name) return;
          const old = p.name;
          p.name = name;
          if (s && p.seat !== null) {
            const seat = p.seat;
            this.data.session = addChat({ ...s, game: { ...s.game, seats: s.game.seats.map((x, i) => (i === seat ? { ...x, name } : x)) } }, null, 'Dealer', `${old} is now ${name}.`);
          }
          return this.changed(true);
        }
        case 'emote': {
          const last = this.emotes.get(id);
          if (!s || p.seat === null || (last && this.deps.now() - last.at < 800)) return;
          this.emotes.set(id, { emote: msg.emote, at: this.deps.now() });
          return this.changed(false);
        }
        case 'rematch':
          if (!isHost || !s || handInProgress(s)) return;
          return this.rematch(!!msg.lobby);
        case 'pause':
          if (!s || (msg.on && !this.solo) || msg.on === this.paused) return;
          this.paused = msg.on;
          this.chat(msg.on ? `${p.name} paused the game.` : 'Play resumes.');
          return this.changed(false);
        case 'chat':
          if (!s) return;
          return this.update(addChat(s, p.seat, p.name, msg.text));
        case 'rebuy':
          return this.rebuy(p);
        case 'deal':
          if (!s || handInProgress(s)) return;
          this.ready.add(id);
          this.paused = false;
          return this.changed(false);
        case 'act': {
          if (!s || p.seat === null) return;
          const l = getLegalActions(s.game);
          if (!l || l.seat !== p.seat) return;
          p.timeouts = 0;
          this.paused = false;
          return this.update(act(s, p.seat, msg.action));
        }
        case 'draw': {
          if (!s || p.seat === null) return;
          const t = getDrawTurn(s.game);
          if (!t || t.seat !== p.seat) return;
          p.timeouts = 0;
          this.paused = false;
          return this.update(drawCards(s, p.seat, msg.discard.slice(0, t.maxDiscard)));
        }
        case 'hello':
          return;
      }
    } catch (e) {
      // Illegal moves (e.g. a raise that's too small) are simply refused.
      this.err(id, e instanceof Error ? e.message : 'That move was refused.');
    }
  }

  private err(id: string, message: string) {
    this.deps.send(id, { t: 'error', message });
  }

  private leave(p: RoomPlayer) {
    if (p.seat === null) {
      this.data.players = this.data.players.filter((x) => x !== p);
    } else {
      p.leaving = true;
    }
    this.connected.delete(p.id);
    if (this.data.hostId === p.id) this.passOwnership(p);
    // Between hands the seat can change hands right away.
    if (this.data.session && !handInProgress(this.data.session)) this.applySeatChanges();
  }

  /** The owner left (or has been away too long): the next person here owns the room. */
  private passOwnership(from: RoomPlayer, onlyIfHere = false) {
    const next = this.data.players.find((x) => x !== from && !x.leaving && this.connected.has(x.id)) ?? (onlyIfHere ? undefined : this.data.players.find((x) => x !== from && !x.leaving));
    if (!next) return;
    this.data.hostId = next.id;
    this.ownerAwaySince = null;
    this.chat(`${next.name} owns the room now${from.leaving || !this.data.players.includes(from) ? '' : ` (${from.name} is away)`}.`);
  }

  /** An owner who has been gone for a while hands the room to someone who's here. */
  private checkOwner() {
    const owner = this.player(this.data.hostId);
    if (!owner) return;
    if (this.connected.has(owner.id)) {
      this.ownerAwaySince = null;
      return;
    }
    this.ownerAwaySince ??= this.deps.now();
    if (this.deps.now() - this.ownerAwaySince >= OWNER_AWAY_MS) this.passOwnership(owner, true);
  }

  private updateSettings(patch: Partial<GameSettings>, turnSeconds?: number) {
    if (turnSeconds !== undefined) this.data.turnSeconds = cleanTurn(turnSeconds);
    const s = this.data.session;
    if (!s) {
      this.data.settings = cleanSettings({ ...this.data.settings, ...patch });
      return this.changed(true);
    }
    const live: Partial<GameSettings> = {};
    for (const k of LIVE_SETTINGS) if (k in patch) (live as Record<string, unknown>)[k] = patch[k];
    const settings = cleanSettings({ ...s.settings, ...live });
    this.data.settings = settings;
    this.update({ ...s, settings });
  }

  private rebuy(p: RoomPlayer) {
    const s = this.data.session;
    if (!s || p.seat === null || s.settings.mode !== 'cash') return;
    if (s.game.seats[p.seat].stack >= s.settings.startingStack) return;
    p.rebuyNext = true;
    if (!handInProgress(s)) this.applySeatChanges();
    this.changed(true);
  }

  // ------------------------------------------------------------ games and standings

  /** The game is over: one player has all the chips, or every person is out. */
  private gameOver(s: GameSession): boolean {
    if (handInProgress(s)) return false;
    const alive = s.game.seats.filter((x) => x.stack > 0).length;
    if (alive <= 1) return true;
    const people = this.data.players.filter((p) => p.seat !== null && !p.leaving);
    return people.length > 0 && people.every((p) => s.game.seats[p.seat!].stack === 0 && !p.rebuyNext && (s.settings.mode === 'tournament' || s.settings.bustPolicy === 'leave'));
  }

  /** Adds the current game to the standings (once). The winner is the person with the most chips, if they're up. */
  private tally() {
    const s = this.data.session;
    if (!s || this.data.tallied) return;
    const people = this.data.players.filter((p) => p.seat !== null);
    if (!people.length || s.game.handsPlayed === 0) return;
    this.data.tallied = true;
    this.data.gamesPlayed = (this.data.gamesPlayed ?? 0) + 1;
    const table = (this.data.standings ??= []);
    const result = people.map((p) => ({ p, stack: s.game.seats[p.seat!].stack, net: s.game.seats[p.seat!].stack - p.buyIns }));
    const best = Math.max(...s.game.seats.map((x) => x.stack));
    const top = result.filter((r) => r.stack === best && r.net > 0);
    for (const r of result) {
      let row = table.find((x) => x.name === r.p.name);
      if (!row) table.push((row = { name: r.p.name, games: 0, wins: 0, net: 0 }));
      row.games += 1;
      row.net += r.net;
      if (top.length === 1 && top[0] === r) row.wins += 1;
    }
    table.sort((a, b) => b.wins - a.wins || b.net - a.net);
    const w = top.length === 1 ? top[0].p.name : null;
    this.chat(w ? `Game over: ${w} wins game ${this.data.gamesPlayed}!` : `Game over (game ${this.data.gamesPlayed}).`);
  }

  /** Owner: a fresh game with everyone here (and anyone waiting), or back to the lobby first. */
  private rematch(lobby: boolean) {
    this.tally();
    this.data.players = this.data.players.filter((p) => !p.leaving);
    for (const p of this.data.players) {
      p.seat = null;
      p.buyIns = 0;
      p.rebuys = 0;
      p.rebuyNext = false;
      p.timeouts = 0;
    }
    this.ready.clear();
    this.emotes.clear();
    this.paused = false;
    this.sentHistory.clear();
    this.data.session = null;
    this.data.tallied = false;
    if (lobby) return this.changed(true);
    this.start();
  }

  // ------------------------------------------------------------ the table

  private start() {
    const settings = this.data.settings;
    const rng = new Rng(Math.floor(this.deps.random() * 2 ** 32));
    const humans = this.data.players.filter((p) => !p.leaving).slice(0, MAX_SEATS);
    const seats = Math.min(MAX_SEATS, Math.max(2, 1 + settings.opponents, humans.length));
    const players: NewPlayer[] = humans.map((p) => ({ id: `p-${p.id}`, name: p.name, isHuman: true, meta: { online: true } }));
    let bots = 0;
    while (players.length < seats) {
      bots += 1;
      players.push(makeBot(settings.difficulty, players.map((x) => x.name), () => rng.next(), String(bots)));
    }
    humans.forEach((p, i) => {
      p.seat = i;
      p.buyIns = settings.startingStack;
    });
    let s = tableSession({ ...settings, playerName: humans[0]?.name ?? 'Host' }, players, Math.floor(this.deps.random() * 2 ** 32), rng, emptyModel(), bots);
    s = addChat(s, null, 'Dealer', `Welcome to room ${this.data.code}: ${gameLabel(settings.variantId, settings.bettingId)}. Good luck, everyone!`);
    this.data.session = s;
    this.changed(true);
  }

  /** Between hands: newcomers sit down, leavers hand their seat to a bot, rebuys go through. */
  private applySeatChanges() {
    let s = this.data.session;
    if (!s || handInProgress(s)) return;
    let game = s.game;
    const settings = s.settings;
    const rng = new Rng(s.tableRngState);
    let botCounter = s.botCounter;
    for (const p of [...this.data.players]) {
      if (p.leaving && p.seat !== null) {
        const seat = game.seats[p.seat];
        botCounter += 1;
        const bot = makeBot(settings.difficulty, game.seats.map((x) => x.name), () => rng.next(), String(botCounter));
        game = setSeat(game, p.seat, { ...bot, stack: seat.stack });
        s = addChat({ ...s, game }, null, 'Dealer', `${bot.name} takes ${p.name}'s seat${seat.stack > 0 ? ` with $${seat.stack}` : ''}.`);
        game = s.game;
        this.data.players = this.data.players.filter((x) => x !== p);
      } else if (p.rebuyNext && p.seat !== null) {
        const amount = settings.startingStack - game.seats[p.seat].stack;
        p.rebuyNext = false;
        if (amount > 0) {
          game = engineRebuy(game, p.seat, amount);
          p.buyIns += amount;
          p.rebuys += 1;
          s = addChat({ ...s, game }, null, 'Dealer', `${p.name} rebuys for $${amount}.`);
          game = s.game;
        }
      }
    }
    for (const p of this.data.players) {
      if (p.seat !== null || p.leaving) continue;
      const human = { id: `p-${p.id}`, name: p.name, isHuman: true, meta: { online: true } };
      if (game.seats.length < MAX_SEATS) {
        game = { ...game, seats: [...game.seats, newSeat(human, settings.startingStack)] };
        p.seat = game.seats.length - 1;
      } else {
        // Take over a bot's seat; the bot leaves with its chips.
        const botSeat = game.seats.findIndex((x, i) => !x.isHuman && !this.bySeat(i));
        if (botSeat < 0) continue;
        s = addChat({ ...s, game }, null, 'Dealer', `${game.seats[botSeat].name} leaves to make room.`);
        game = setSeat(s.game, botSeat, human);
        p.seat = botSeat;
      }
      p.buyIns = settings.startingStack;
      s = addChat({ ...s, game }, null, 'Dealer', `${p.name} sits down with $${settings.startingStack}.`);
      game = s.game;
    }
    this.data.session = { ...s, game, botCounter, tableRngState: rng.state };
  }

  /** Can another hand be dealt? Needs two players with chips, one of them a person. */
  private canDeal(s: GameSession): boolean {
    const withChips = s.game.seats.filter((p, i) => p.stack > 0 || this.bySeat(i)?.rebuyNext);
    return withChips.length >= 2 && withChips.some((p) => p.isHuman);
  }

  private dealNext() {
    const s0 = this.data.session;
    if (!s0 || handInProgress(s0)) return;
    this.applySeatChanges();
    const s = this.data.session!;
    if (!this.canDeal(s)) return this.changed(true);
    this.ready.clear();
    this.update(nextHand({ ...s, status: 'playing' }));
  }

  /** A new table state: tidy it, save, tell everyone, and schedule what happens next. */
  private update(next: GameSession) {
    const s = { ...next, status: 'playing' as const };
    if (s.history.length > ROOM_HISTORY || s.history.some((r) => r.start)) {
      s.history = s.history.slice(-ROOM_HISTORY).map((r) => (r.start ? { ...r, start: undefined } : r));
    }
    this.data.session = s;
    if (this.gameOver(s)) this.tally();
    this.changed(true);
  }

  private changed(save: boolean) {
    this.version += 1;
    if (save) {
      this.data.lastActive = this.deps.now();
      this.deps.save(this.data);
    }
    this.schedule();
    this.broadcast();
  }

  private touch() {
    this.data.lastActive = this.deps.now();
  }

  private chat(text: string) {
    if (this.data.session) this.data.session = addChat(this.data.session, null, 'Dealer', text);
  }

  /** Works out the one thing the room is waiting for and sets a timer for it. */
  private schedule() {
    if (this.timer !== null) this.deps.clearTimer(this.timer);
    this.timer = null;
    this.turn = null;
    this.nextDealAt = null;
    const s = this.data.session;
    // Nobody here: the table waits until someone comes back.
    if (!s || !this.anyoneHere) return;
    if (this.paused && !this.solo) this.paused = false;
    // Paused: nothing moves, no clocks run.
    if (this.paused) return;
    const g = s.game;
    const h = g.hand;
    const v = this.version;
    const later = (ms: number, fn: () => void | Promise<void>) => {
      this.timer = this.deps.setTimer(() => {
        this.timer = null;
        if (this.version === v) void fn();
      }, ms);
    };
    const botMs = Math.max(MIN_BOT_MS, s.settings.botDelayMs);

    if (h && h.phase !== 'complete') {
      if (h.phase === 'street-end') {
        const running = g.seats.filter((p) => p.status === 'active').length < 2;
        return later(running ? 1500 : Math.min(1800, Math.max(900, botMs * 1.6)), () => this.update(advanceHand(s)));
      }
      const dt = getDrawTurn(g);
      const l = dt ? null : getLegalActions(g);
      const seat = dt?.seat ?? l?.seat;
      if (seat === undefined) return;
      const person = this.bySeat(seat);
      if (!g.seats[seat].isHuman || !person) {
        return later(botMs, async () => {
          if (dt) return this.update(drawCards(s, seat, getBotDraw(s.game, () => this.deps.random())));
          const action = await getBotAction(s.game, s.model, () => this.deps.random());
          if (this.version === v) this.update(act(s, seat, action));
        });
      }
      const here = this.connected.has(person.id) && !person.leaving;
      // Gone for good: act at once. Away: a few seconds (less once they've missed a couple of turns).
      const limit = person.leaving ? 300 : !here ? (person.timeouts >= 2 ? 1500 : AWAY_MS) : this.data.turnSeconds > 0 ? this.data.turnSeconds * 1000 : null;
      this.turn = { seat, deadline: limit === null ? null : this.deps.now() + limit };
      if (limit === null) return;
      return later(limit, () => {
        person.timeouts += 1;
        if (here) this.chat(`${person.name} ran out of time.`);
        const cur = this.data.session!;
        if (dt) {
          // Out of time: stand pat, or (when cards must be thrown away or passed) let the game pick sensibly.
          const t = getDrawTurn(cur.game);
          return this.update(drawCards(cur, seat, t && t.minDiscard ? getBotDraw(cur.game, () => this.deps.random()) : []));
        }
        const legal = getLegalActions(cur.game)!;
        this.update(act(cur, seat, legal.canCheck ? { type: 'check' } : { type: 'fold' }));
      });
    }

    // Between hands. Nothing to deal (e.g. everyone else is broke): wait for a rebuy or a newcomer.
    const newcomers = this.data.players.some((p) => p.seat === null && !p.leaving);
    if (h && !this.canDeal(s) && !newcomers) return;
    const seated = this.data.players.filter((p) => p.seat !== null && !p.leaving && this.connected.has(p.id) && g.seats[p.seat].stack > 0);
    const allReady = seated.length > 0 && seated.every((p) => this.ready.has(p.id));
    const ms = !h ? FIRST_HAND_MS : allReady ? 300 : NEXT_HAND_MS;
    this.nextDealAt = this.deps.now() + ms;
    later(ms, () => this.dealNext());
  }

  // ------------------------------------------------------------ what each player sees

  broadcast() {
    for (const p of this.data.players) if (this.connected.has(p.id)) this.deps.send(p.id, this.stateFor(p));
  }

  stateFor(p: RoomPlayer): ServerMsg {
    const s = this.data.session;
    const now = this.deps.now();
    const n = s?.game.seats.length ?? 0;
    const me = p.seat;
    const f = me === null || !s ? (i: number) => i : seatMapper(n, me);
    const room: RoomInfo = {
      code: this.data.code,
      you: p.id,
      hostId: this.data.hostId,
      started: !!s,
      players: this.data.players.map((x) => ({
        id: x.id,
        name: x.name,
        connected: this.connected.has(x.id),
        isHost: x.id === this.data.hostId,
        seat: x.seat === null ? null : f(x.seat),
        ...(x.rating !== undefined ? { rating: x.rating } : {}),
      })),
      settings: this.data.settings,
      turnSeconds: this.data.turnSeconds,
      turn: this.turn ? { seat: f(this.turn.seat), msLeft: this.turn.deadline === null ? null : Math.max(0, this.turn.deadline - now) } : null,
      ready: [...this.ready],
      nextHandIn: this.nextDealAt === null ? null : Math.max(0, this.nextDealAt - now),
      paused: this.paused,
      canPause: !!s && this.solo,
      gameOver: !!s && this.gameOver(s),
      gamesPlayed: this.data.gamesPlayed ?? 0,
      standings: this.data.standings ?? [],
      emotes: this.data.players.flatMap((x) => {
        const e = this.emotes.get(x.id);
        return e && x.seat !== null && now - e.at < EMOTE_MS ? [{ seat: f(x.seat), emote: e.emote, msAgo: now - e.at }] : [];
      }),
    };
    if (!s || me === null) return { t: 'state', room, view: null };
    const view = seatView(s, me, p.buyIns, p.rebuys);
    const last = s.history[s.history.length - 1];
    const histKey = `${me}:${s.history.length}:${last?.number ?? 0}`;
    const sameHistory = this.sentHistory.get(p.id) === histKey;
    this.sentHistory.set(p.id, histKey);
    if (sameHistory) view.history = [];
    view.status = this.statusFor(s, me);
    // Other people show as people, not as bots.
    view.game.seats.forEach((seat, i) => {
      if (i > 0 && seat.isHuman) seat.meta = { ...seat.meta, online: true, connected: room.players.some((x) => x.seat === i && x.connected) };
      const rating = room.players.find((x) => x.seat === i)?.rating;
      if (seat.isHuman && rating !== undefined) seat.meta = { ...seat.meta, rating };
    });
    const ownerSeat = room.players.find((x) => x.isHost)?.seat;
    if (ownerSeat !== null && ownerSeat !== undefined && view.game.seats[ownerSeat]) view.game.seats[ownerSeat].meta = { ...view.game.seats[ownerSeat].meta, online: true, owner: true };
    return { t: 'state', room, view, ...(sameHistory ? { sameHistory: true } : {}) };
  }

  private statusFor(s: GameSession, seat: number): GameSession['status'] {
    if (handInProgress(s)) return 'playing';
    const mine = s.game.seats[seat].stack;
    const others = s.game.seats.filter((p, i) => i !== seat && p.stack > 0).length;
    if (mine === 0) return s.settings.mode === 'tournament' ? 'lost' : this.bySeat(seat)?.rebuyNext ? 'playing' : 'busted';
    if (others === 0 && (s.settings.mode === 'tournament' || s.settings.bustPolicy === 'leave')) return 'won';
    return 'playing';
  }
}

/** Shown in the lobby: the game the host picked. */
export function describeSettings(s: GameSettings): string {
  const game = getVariant(s.variantId).name;
  return `${s.play === 'ranked' ? '🏆 Ranked · ' : ''}${game} · ${s.bettingId.replace('-', ' ')} · $${s.smallBlind}/$${s.bigBlind} · ${s.mode === 'tournament' ? 'Tournament' : 'Cash'} · $${s.startingStack.toLocaleString()} each`;
}
