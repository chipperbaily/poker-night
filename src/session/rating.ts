/**
 * The player's lasting record: a rating that rises with steady winning and
 * drops for losing (and sharply for going broke), plus lifetime stats.
 * Pure functions over plain JSON; storage lives in src/storage/profile.ts.
 */
import { PlayerStats, BotMeta, Difficulty } from '../bots';
import { GameSession, HUMAN_SEAT } from './session';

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
}

export const START_RATING = 1000;
export const BUST_PENALTY = 20;

export function emptyProfile(): PlayerProfile {
  return {
    version: 1, rating: START_RATING, peakRating: START_RATING, handsPlayed: 0, handsWon: 0, showdowns: 0, showdownsWon: 0,
    netChips: 0, biggestPotWon: 0, busts: 0, tournamentsPlayed: 0, tournamentsWon: 0, sessionNets: {}, ratingHistory: [], style: null,
  };
}

const TITLES: [number, string][] = [
  [1600, 'Legend'], [1400, 'Pro'], [1250, 'Shark'], [1100, 'Grinder'], [1000, 'Regular'], [900, 'Rookie'], [0, 'Fish'],
];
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
 * Update the profile after a finished hand. Wins against tougher bots count
 * for more, losses to them cost less. Going broke costs an extra 20 points,
 * so shoving every hand is a losing strategy for your rating too.
 */
export function recordHand(profile: PlayerProfile, s: GameSession): { profile: PlayerProfile; delta: number } {
  const h = s.game.hand;
  const r = h?.result;
  if (!h || !r || h.startStacks[HUMAN_SEAT] === 0) return { profile, delta: 0 };
  const p: PlayerProfile = structuredClone(profile);
  const net = r.netChange[HUMAN_SEAT];
  const bb = s.game.config.bigBlind;
  const f = tableFactor(s);
  const swing = Math.tanh(net / bb / 25) * 6;
  let delta = swing > 0 ? swing * f : swing / f;
  const busted = s.game.seats[HUMAN_SEAT].stack === 0;
  if (busted) {
    delta -= BUST_PENALTY;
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
  p.rating = Math.max(100, p.rating + delta);
  p.peakRating = Math.max(p.peakRating, p.rating);
  p.ratingHistory = [...p.ratingHistory, Math.round(p.rating)].slice(-200);
  p.style = s.model.players['human'] ?? p.style;
  return { profile: p, delta };
}

/** Bonus or penalty when a tournament ends. */
export function recordTournament(profile: PlayerProfile, s: GameSession): { profile: PlayerProfile; delta: number } {
  const p: PlayerProfile = structuredClone(profile);
  const won = s.status === 'won';
  const field = s.settings.opponents + 1;
  const left = s.game.seats.filter((x, i) => i !== HUMAN_SEAT && x.stack > 0).length;
  const place = won ? 1 : left + 1;
  const f = s.game.seats.filter((x) => x.meta).reduce((a, x) => a + (DIFF_FACTOR[(x.meta as BotMeta).difficulty] ?? 1), 0) / Math.max(1, field - 1);
  const delta = won ? 40 * f : ((field - place) * 8 - 15) * (place <= field / 2 ? f : 1 / f);
  p.tournamentsPlayed++;
  if (won) p.tournamentsWon++;
  p.rating = Math.max(100, p.rating + delta);
  p.peakRating = Math.max(p.peakRating, p.rating);
  p.ratingHistory = [...p.ratingHistory, Math.round(p.rating)].slice(-200);
  return { profile: p, delta };
}

export function bestSession(p: PlayerProfile): number {
  const v = Object.values(p.sessionNets);
  return v.length ? Math.max(...v) : 0;
}
