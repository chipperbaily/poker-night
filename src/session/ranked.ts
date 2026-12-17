/**
 * Ranked play: the fixed rules that make results comparable between friends.
 *
 * Casual (the default) is everything else: every game and fun variation, the
 * coach, undo, free rebuys and its own just-for-fun weekly board. Ranked is:
 * classic games only, fixed $5/$10 stakes with a $1,000 buy-in, the usual
 * betting for each game, no wild cards, Real table mode forced on, and a set
 * bot lineup for your tier. Results go to the weekly ranked board (net in big
 * blinds, every buy-in counted) and a skill rating that never resets.
 *
 * Pure rules only: the social hub (src/online/socialHub.ts) keeps the scores.
 */
import { BotMeta, Difficulty } from '../bots';
import { getVariant, groupVariants } from '../engine';
import { DEFAULT_SETTINGS, GameSettings, USUAL_BETTING } from './settings';
import type { GameSession } from './session';
import { createSession, HUMAN_SEAT } from './session';


export const RANKED_STACK = 1000;
export const RANKED_SMALL_BLIND = 5;
export const RANKED_BIG_BLIND = 10;
/** Hands in a week before you count on the ranked board. */
export const RANKED_MIN_HANDS = 200;

export const isRanked = (s: Pick<GameSettings, 'play'> | null | undefined) => s?.play === 'ranked';

/** The games that count: the classic casino games (no fun variations, no blackjack). */
export function rankedGames(): string[] {
  return groupVariants().classic.map((v) => v.id);
}
export const isRankedGame = (variantId: string) => rankedGames().includes(variantId);

// ---- Tiers and the skill rating

export interface Tier {
  id: 'bronze' | 'silver' | 'gold' | 'platinum' | 'diamond';
  name: string;
  icon: string;
  /** Skill rating where the tier starts. */
  min: number;
  /** The bots you face at this tier. */
  lineup: Difficulty[];
}

export const TIERS: Tier[] = [
  { id: 'bronze', name: 'Bronze', icon: '🥉', min: 0, lineup: ['medium', 'medium', 'medium', 'medium', 'medium'] },
  { id: 'silver', name: 'Silver', icon: '🥈', min: 1250, lineup: ['medium', 'medium', 'hard', 'medium', 'medium'] },
  { id: 'gold', name: 'Gold', icon: '🥇', min: 1350, lineup: ['medium', 'hard', 'medium', 'hard', 'medium'] },
  { id: 'platinum', name: 'Platinum', icon: '💠', min: 1450, lineup: ['hard', 'medium', 'hard', 'hard', 'medium'] },
  { id: 'diamond', name: 'Diamond', icon: '💎', min: 1550, lineup: ['hard', 'hard', 'hard', 'hard', 'hard'] },
];

/** Everyone starts here (Bronze, a little under Silver). */
export const START_SKILL = 1200;

/** The tier your skill rating alone earns. */
export function skillTier(skill: number): number {
  let t = 0;
  TIERS.forEach((tier, i) => {
    if (skill >= tier.min) t = i;
  });
  return t;
}

/** Ratings the skill model gives each opponent. People are harder to read than any bot. */
export const BOT_SKILL: Record<Difficulty, number> = { easy: 1000, medium: 1200, hard: 1400 };
export const PERSON_SKILL = 1450;

/** Average skill of the opponents who were dealt into a hand (what the rating weighs your result against). */
export function opponentSkill(s: GameSession): { skill: number; people: boolean } {
  const h = s.game.hand;
  const others = s.game.seats.filter((p, i) => i !== HUMAN_SEAT && (h ? h.startStacks[i] > 0 : p.stack > 0));
  if (!others.length) return { skill: BOT_SKILL.medium, people: false };
  let people = false;
  const total = others.reduce((sum, p) => {
    if (p.isHuman || (p.meta as { online?: boolean } | undefined)?.online) {
      people = true;
      return sum + PERSON_SKILL;
    }
    const level = (p.meta as BotMeta | undefined)?.difficulty ?? 'medium';
    return sum + (BOT_SKILL[level] ?? BOT_SKILL.medium);
  }, 0);
  return { skill: total / others.length, people };
}

/** One hand never moves the rating as if it were bigger than this (big blinds). */
export const SKILL_CLAMP_BB = 25;
/** 100 rating points = beating the table by 0.1 big blinds a hand (10 bb/100). */
export const BB_PER_100_POINTS = 0.1;

/**
 * The new skill rating after one hand. Like chess Elo, but scored in big blinds:
 * you're expected to win (your skill − theirs) / 100 × 0.1 bb a hand, and move by
 * how far you beat or missed that. Beating strong opponents counts for more,
 * and farming weak ones barely moves you. New players move faster.
 */
export function updateSkill(skill: number, units: number, oppSkill: number, handsSoFar: number): number {
  const expected = ((skill - oppSkill) / 100) * BB_PER_100_POINTS;
  const result = Math.max(-SKILL_CLAMP_BB, Math.min(SKILL_CLAMP_BB, units));
  const k = handsSoFar < 300 ? 0.6 : 0.25;
  return skill + k * (result - expected);
}

// ---- Seasons (monthly) and weeks

/** The week a moment belongs to, e.g. "2026-W51" (ISO weeks: Monday to Sunday, UTC). */
export function weekKey(ms: number): string {
  const d = new Date(ms);
  const day = (d.getUTCDay() + 6) % 7; // Monday = 0
  const thursday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day + 3));
  const yearStart = Date.UTC(thursday.getUTCFullYear(), 0, 1);
  const week = 1 + Math.floor((thursday.getTime() - yearStart) / (7 * 86400000));
  return `${thursday.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}


/** The season a moment belongs to: a calendar month (UTC), e.g. "2026-12". */
export function seasonKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}
export function seasonEnds(ms: number): number {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
}
export function seasonName(key: string): string {
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString('en', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/**
 * Your tier for the season: what your skill earns, but never more than one
 * tier below where you finished last season. A bad month costs one tier at most.
 */
export function shownTier(skill: number, floor: number): number {
  return Math.max(skillTier(skill), floor);
}
export const floorAfter = (lastSeasonTier: number) => Math.max(0, lastSeasonTier - 1);

// ---- Rebuys

/**
 * The extra a ranked rebuy costs, in big blinds: the first rebuy of the week is
 * free, then 10% of a buy-in on the 2nd, 20% on the 3rd... up to 50%.
 * `rebuyNumber` counts this week's rebuys including this one.
 */
export function rebuyFeeBB(rebuyNumber: number): number {
  if (rebuyNumber < 2) return 0;
  const pct = Math.min(0.5, 0.1 * (rebuyNumber - 1));
  return Math.round((RANKED_STACK / RANKED_BIG_BLIND) * pct);
}
export const rebuyFeeDollars = (rebuyNumber: number) => rebuyFeeBB(rebuyNumber) * RANKED_BIG_BLIND;

// ---- Settings

/**
 * Ranked settings: whatever was asked for, held to the ranked rules. Safe to
 * call again on settings that are already ranked (and used by online rooms to
 * check what the owner sends).
 */
export function rankedSettings(raw: Partial<GameSettings>, tier = 0, online = false): GameSettings {
  const games = rankedGames();
  const variantId = raw.variantId && games.includes(raw.variantId) ? raw.variantId : 'holdem';
  const lineup = TIERS[Math.max(0, Math.min(TIERS.length - 1, tier))].lineup;
  const gameSwitch = raw.gameSwitch === 'rotate' || raw.gameSwitch === 'dealer' ? raw.gameSwitch : 'fixed';
  return {
    ...DEFAULT_SETTINGS,
    playerName: raw.playerName ?? DEFAULT_SETTINGS.playerName,
    botDelayMs: raw.botDelayMs ?? DEFAULT_SETTINGS.botDelayMs,
    autoDeal: raw.autoDeal ?? DEFAULT_SETTINGS.autoDeal,
    play: 'ranked',
    mode: 'cash',
    variantId,
    bettingId: USUAL_BETTING[variantId] ?? 'no-limit',
    startingStack: RANKED_STACK,
    smallBlind: RANKED_SMALL_BLIND,
    bigBlind: RANKED_BIG_BLIND,
    bustPolicy: 'replace',
    wild: 'none',
    gameSwitch,
    mixGames: (raw.mixGames ?? []).filter((id) => games.includes(id)),
    // Online rooms: the owner picks the bot level (the rating weighs it). Solo: your tier's lineup.
    ...(online
      ? { opponents: raw.opponents ?? DEFAULT_SETTINGS.opponents, difficulty: raw.difficulty ?? 'medium' }
      : { opponents: lineup.length, difficulty: 'mixed', lineup: raw.lineup && raw.lineup.length ? raw.lineup : lineup }),
  };
}

/** What the player may change mid-game in a ranked session (everything else stays fixed). */
export function rankedPatch(cur: GameSettings, patch: Partial<GameSettings>): GameSettings {
  return rankedSettings({ ...cur, ...patch, lineup: cur.lineup }, 0, !cur.lineup);
}

/** A bot level for seat `i` (1 = first bot) when the settings name a lineup. */
export function lineupLevel(settings: GameSettings, seat: number): Difficulty | null {
  const l = settings.lineup;
  return l && l.length ? l[(Math.max(1, seat) - 1) % l.length] : null;
}

/** The name of a game for ranked lists, e.g. "Hold'em (no limit)". */
export function rankedGameLabel(variantId: string): string {
  return `${getVariant(variantId).name} · ${(USUAL_BETTING[variantId] ?? 'no-limit').replace('-', ' ')}`;
}

/**
 * A new ranked game at your tier's table, carrying this week's bankroll.
 * The bots start fresh (they don't bring what they learned about you from
 * casual games), so ranked bots are the same for everyone.
 */
export function createRankedSession(base: Partial<GameSettings>, tier: number, stack: number, seed?: number): GameSession {
  const settings = rankedSettings(base, tier);
  const s = createSession(settings, seed, null);
  const carried = Math.max(0, Math.round(stack));
  return {
    ...s,
    game: { ...s.game, seats: s.game.seats.map((p, i) => (i === HUMAN_SEAT ? { ...p, stack: carried } : p)) },
    buyIns: carried,
  };
}
