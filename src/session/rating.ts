/**
 * The player's lasting record: a rating that rises with steady winning and
 * drops for losing (and sharply for going broke), plus lifetime stats.
 * Pure functions over plain JSON; storage lives in src/storage/profile.ts.
 */
import { PlayerStats, BotMeta, Difficulty } from '../bots';
import { getVariant, HandCategory, wildRuleFor } from '../engine';
import { Achievement, allHardTable, checkAchievements, HandFacts } from './achievements';
import { GameSession, HUMAN_SEAT } from './session';

/** Your record against one of the regulars. */
export interface RivalRecord {
  hands: number;
  /** Showdowns where you both showed cards, and how many you won. */
  showdowns: number;
  beatThem: number;
  /** Chips that moved between you (positive: you took theirs). */
  net: number;
}

/** How a rivalry reads, once you've seen enough of each other. */
export function rivalryLabel(r: RivalRecord | undefined): { label: string; icon: string; detail: string } | null {
  if (!r || r.hands < 15) return null;
  const lost = r.showdowns - r.beatThem;
  const score = r.showdowns ? `${r.beatThem}-${lost} in showdowns` : 'no showdowns yet';
  const chips = `${r.net >= 0 ? '+' : '-'}$${Math.abs(Math.round(r.net)).toLocaleString()}`;
  const detail = `${score}, ${chips} over ${r.hands} hands`;
  if (r.showdowns >= 5 && r.beatThem / r.showdowns <= 0.35) return { label: 'Nemesis', icon: '😈', detail };
  if (r.showdowns >= 5 && r.beatThem / r.showdowns >= 0.65) return { label: 'Your pigeon', icon: '🐦', detail };
  return { label: 'Rival', icon: '⚔️', detail };
}

export interface GameTally {
  hands: number;
  won: number;
  net: number;
}

export interface PlayerProfile {
  version: 1;
  rating: number;
  peakRating: number;
  handsPlayed: number;
  handsWon: number;
  showdowns: number;
  showdownsWon: number;
  netChips: number;
  biggestPotWon: number;
  busts: number;
  tournamentsPlayed: number;
  tournamentsWon: number;
  /** Net result of each recent game, by session id. */
  sessionNets: Record<string, number>;
  ratingHistory: number[];
  /** How you play, as the bots have learned it. Carried into new games. */
  style: PlayerStats | null;
  /** Results per game (variant id). */
  byGame: Record<string, GameTally>;
  /** Showdowns won, by the category of your winning hand. */
  winningHands: Record<string, number>;
  /** How the coach graded your decisions. */
  coachGrades: { good: number; ok: number; mistake: number };
  /**
   * Your leaks, weighted toward recent play: every reviewed decision fades the old counts a little.
   * `decisions` is the faded number of decisions reviewed; `counts` the faded number showing each leak.
   */
  leaks?: { decisions: number; counts: Record<string, number>; lifetime: Record<string, number> };
  /** Pots won in a row right now, and the best run ever. */
  streak: number;
  bestStreak: number;
  /** Achievement id -> when it was earned. */
  achievements: Record<string, number>;
  /** Your record against each of the regulars (by character id). */
  rivals: Record<string, RivalRecord>;
  /** What you've seen behind each regular's tells: character id -> cue id -> times strong/weak at showdown. */
  tellNotes: Record<string, Record<string, { strong: number; weak: number }>>;
}

/** A little above the Regular line, so a new player's first lost hand doesn't drop them a rank. */
export const START_RATING = 1010;
/** Casual is meant to be fun: going broke stings a little, not a lot. */
export const BUST_PENALTY = 5;
/** Casual rating leans upward: wins count 1.5x, losses only half, so steady play climbs. */
const WIN_BOOST = 1.5;
const LOSS_EASE = 0.5;
/** The most one busted hand can cost, bust penalty included. */
const MAX_BUST_DROP = 8;

export function emptyProfile(): PlayerProfile {
  return {
    version: 1, rating: START_RATING, peakRating: START_RATING, handsPlayed: 0, handsWon: 0, showdowns: 0, showdownsWon: 0,
    netChips: 0, biggestPotWon: 0, busts: 0, tournamentsPlayed: 0, tournamentsWon: 0, sessionNets: {}, ratingHistory: [], style: null,
    byGame: {}, winningHands: {}, coachGrades: { good: 0, ok: 0, mistake: 0 }, streak: 0, bestStreak: 0, achievements: {}, rivals: {}, tellNotes: {},
  };
}

const TITLES: [number, string][] = [
  [1600, 'Legend'], [1400, 'Pro'], [1250, 'Shark'], [1100, 'Grinder'], [1000, 'Regular'], [900, 'Rookie'], [0, 'Fish'],
];
/** Rank badges: the title for a rating, with its icon. */
const RANK_ICONS: Record<string, string> = { Legend: '🌟', Pro: '🎖️', Shark: '🦈', Grinder: '⚙️', Regular: '🃏', Rookie: '🌱', Fish: '🐟' };
export interface Rank {
  title: string;
  icon: string;
  min: number;
  /** The next rank up and the rating it needs, if any. */
  next: { title: string; min: number } | null;
}
export function rankOf(rating: number): Rank {
  const i = TITLES.findIndex(([min]) => rating >= min);
  const [min, title] = TITLES[i];
  const up = i > 0 ? TITLES[i - 1] : null;
  return { title, icon: RANK_ICONS[title] ?? '⭐', min, next: up ? { title: up[1], min: up[0] } : null };
}
export function ratingTitle(rating: number): string {
  return TITLES.find(([min]) => rating >= min)![1];
}

const DIFF_FACTOR: Record<Difficulty, number> = { easy: 0.7, medium: 1, hard: 1.35 };

/** Average strength of the bots you played against this hand. */
function tableFactor(s: GameSession): number {
  const h = s.game.hand!;
  const bots = s.game.seats.filter((p, i) => i !== HUMAN_SEAT && h.startStacks[i] > 0 && p.meta);
  if (!bots.length) return 1;
  return bots.reduce((a, p) => a + (DIFF_FACTOR[(p.meta as BotMeta).difficulty] ?? 1), 0) / bots.length;
}

export function sessionNet(s: GameSession): number {
  const me = s.game.seats[HUMAN_SEAT];
  const buyIns = s.buyIns ?? s.settings.startingStack * (1 + s.rebuys);
  return me.stack + me.totalBet - buyIns;
}

/**
 * Update the profile after a finished hand. The ⭐ casual rating is meant to be fun, so it leans
 * upward: wins count 1.5x and losses half, wins against tougher bots count for more and losses to
 * them cost less (losses to easy bots never cost extra). Going broke costs a few extra points
 * (capped), so shoving every hand still isn't free.
 */
export function recordHand(profile: PlayerProfile, s: GameSession): { profile: PlayerProfile; delta: number; unlocked: Achievement[] } {
  const h = s.game.hand;
  const r = h?.result;
  if (!h || !r || h.startStacks[HUMAN_SEAT] === 0) return { profile, delta: 0, unlocked: [] };
  const p: PlayerProfile = structuredClone(profile);
  const net = r.netChange[HUMAN_SEAT];
  const bb = s.game.config.bigBlind;
  const f = tableFactor(s);
  const swing = Math.tanh(net / bb / 25) * 6;
  let delta = swing > 0 ? swing * WIN_BOOST * f : (swing * LOSS_EASE) / Math.max(1, f);
  const busted = s.game.seats[HUMAN_SEAT].stack === 0;
  if (busted) {
    delta = Math.max(-MAX_BUST_DROP, delta - BUST_PENALTY);
    p.busts++;
  }
  const won = r.pots.filter((x) => x.winners.includes(HUMAN_SEAT)).reduce((a, x) => a + x.amount / x.winners.length, 0);
  p.handsPlayed++;
  if (net > 0) p.handsWon++;
  if (r.hands.some((x) => x.seat === HUMAN_SEAT)) {
    p.showdowns++;
    if (won > 0) p.showdownsWon++;
  }
  p.netChips += net;
  p.biggestPotWon = Math.max(p.biggestPotWon, Math.round(won));
  p.sessionNets[s.id] = sessionNet(s);
  const ids = Object.keys(p.sessionNets);
  if (ids.length > 30) delete p.sessionNets[ids[0]];
  // The ⭐ casual rating counts casual play only; ranked hands move your ranked skill instead
  // (your stats above still count every hand).
  if (s.settings.play === 'ranked') delta = 0;
  else {
    p.rating = Math.max(100, p.rating + delta);
    p.peakRating = Math.max(p.peakRating, p.rating);
    p.ratingHistory = [...p.ratingHistory, Math.round(p.rating)].slice(-200);
  }
  p.style = s.model.players['human'] ?? p.style;

  // Per-game results, hand types, streaks and coach grades.
  const variantId = s.game.config.variantId;
  const g = p.byGame[variantId] ?? { hands: 0, won: 0, net: 0 };
  p.byGame = { ...p.byGame, [variantId]: { hands: g.hands + 1, won: g.won + (net > 0 ? 1 : 0), net: g.net + net } };
  const mine = r.hands.find((x) => x.seat === HUMAN_SEAT);
  // Lowball hands aren't flushes and full houses in the usual sense, so they don't count toward hand types.
  const showdownWin = mine && won > 0 && !getVariant(variantId).lowball ? mine.hand.category : null;
  if (showdownWin !== null) p.winningHands = { ...p.winningHands, [showdownWin]: (p.winningHands[showdownWin] ?? 0) + 1 };
  p.streak = net > 0 ? p.streak + 1 : net < 0 ? 0 : p.streak;
  p.bestStreak = Math.max(p.bestStreak, p.streak);
  const record = s.history[s.history.length - 1];
  if (record?.number === h.number) {
    for (const d of record.decisions ?? []) {
      p.coachGrades[d.verdict]++;
      // About the last 300 decisions count most.
      const fade = 0.997;
      const prev = p.leaks ?? { decisions: 0, counts: {}, lifetime: {} };
      const counts: Record<string, number> = {};
      for (const [k, v] of Object.entries(prev.counts)) counts[k] = v * fade;
      if (d.leak) counts[d.leak] = (counts[d.leak] ?? 0) + 1;
      p.leaks = {
        decisions: prev.decisions * fade + 1,
        counts,
        lifetime: d.leak ? { ...prev.lifetime, [d.leak]: (prev.lifetime[d.leak] ?? 0) + 1 } : prev.lifetime,
      };
    }
  }

  // Rivalries with the regulars at the table.
  const iWonPot = r.pots.some((x) => x.winners.includes(HUMAN_SEAT));
  p.rivals = { ...p.rivals };
  s.game.seats.forEach((seat, i) => {
    const castId = (seat.meta as BotMeta | undefined)?.castId;
    if (!castId || i === HUMAN_SEAT || h.startStacks[i] === 0) return;
    const rec = { ...(p.rivals[castId] ?? { hands: 0, showdowns: 0, beatThem: 0, net: 0 }) };
    rec.hands++;
    if (mine && r.hands.some((x) => x.seat === i)) {
      rec.showdowns++;
      if (iWonPot && !r.pots.some((x) => x.winners.includes(i))) rec.beatThem++;
    }
    const theirs = r.netChange[i];
    if (net > 0 && theirs < 0) rec.net += Math.min(net, -theirs);
    if (net < 0 && theirs > 0) rec.net -= Math.min(-net, theirs);
    p.rivals[castId] = rec;
  });

  // Tells you saw this hand, from players whose cards were then shown.
  for (const t of s.tells ?? []) {
    const castId = (s.game.seats[t.seat]?.meta as BotMeta | undefined)?.castId;
    if (t.hand !== h.number || !castId || !r.hands.some((x) => x.seat === t.seat)) continue;
    const forBot = { ...(p.tellNotes[castId] ?? {}) };
    const n = { ...(forBot[t.cue] ?? { strong: 0, weak: 0 }) };
    n[t.truth]++;
    forBot[t.cue] = n;
    p.tellNotes = { ...p.tellNotes, [castId]: forBot };
  }

  const facts: HandFacts = {
    won,
    net,
    bigBlind: bb,
    showdownWin,
    royal: showdownWin === HandCategory.StraightFlush && mine!.hand.tiebreak[0] === 14,
    bluffWin: won > 0 && !r.hands.length && wasBluff(s),
    stack: s.game.seats[HUMAN_SEAT].stack,
    startingStack: s.settings.startingStack,
    allHard: allHardTable(s.game.seats),
    variantId,
    tournamentWon: false,
  };
  const unlocked = checkAchievements(p, facts);
  return { profile: p, delta, unlocked };
}

/** You won uncontested after betting last, holding no pair or better. */
function wasBluff(s: GameSession): boolean {
  const h = s.game.hand!;
  const lastAction = [...h.events].reverse().find((e) => e.kind === 'action');
  if (!lastAction || lastAction.kind !== 'action' || lastAction.seat !== HUMAN_SEAT) return false;
  if (lastAction.action !== 'bet' && lastAction.action !== 'raise') return false;
  if (lastAction.street === 'preflop') return false;
  const hole = s.game.seats[HUMAN_SEAT].holeCards;
  if (hole.length + h.board.length < 5) return false;
  if (getVariant(s.game.config.variantId).lowball) return false;
  try {
    return getVariant(s.game.config.variantId).bestHand(hole, h.board, wildRuleFor(s.game.config, h)).category === HandCategory.HighCard;
  } catch {
    return false;
  }
}

/** Bonus or penalty when a tournament ends. */
export function recordTournament(profile: PlayerProfile, s: GameSession): { profile: PlayerProfile; delta: number; unlocked: Achievement[] } {
  const p: PlayerProfile = structuredClone(profile);
  const won = s.status === 'won';
  const field = s.settings.opponents + 1;
  const left = s.game.seats.filter((x, i) => i !== HUMAN_SEAT && x.stack > 0).length;
  const place = won ? 1 : left + 1;
  const f = s.game.seats.filter((x) => x.meta).reduce((a, x) => a + (DIFF_FACTOR[(x.meta as BotMeta).difficulty] ?? 1), 0) / Math.max(1, field - 1);
  // Busting out early costs a little (never more for easy fields); a deep run still pays.
  const base = (field - place) * 8 - 6;
  const delta = won ? 40 * f : base >= 0 ? base * f : base / Math.max(1, f);
  p.tournamentsPlayed++;
  if (won) p.tournamentsWon++;
  p.rating = Math.max(100, p.rating + delta);
  p.peakRating = Math.max(p.peakRating, p.rating);
  p.ratingHistory = [...p.ratingHistory, Math.round(p.rating)].slice(-200);
  return { profile: p, delta, unlocked: checkAchievements(p, null) };
}

export function bestSession(p: PlayerProfile): number {
  const v = Object.values(p.sessionNets);
  return v.length ? Math.max(...v) : 0;
}
