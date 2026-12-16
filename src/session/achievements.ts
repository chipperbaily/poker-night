/**
 * Achievements and the tables they lead to. Pure data plus checks over the
 * player's profile; the profile records what happened, this decides what it earns.
 */
import { BotMeta } from '../bots';
import { HandCategory } from '../engine';
import { rivalryLabel, type PlayerProfile } from './rating';
import type { GameSettings } from './settings';

/** What happened in the hand that just finished, as far as achievements care. */
export interface HandFacts {
  won: number;
  net: number;
  bigBlind: number;
  /** Category of your hand when you won a showdown. */
  showdownWin: HandCategory | null;
  /** Your straight flush was ace-high. */
  royal: boolean;
  /** Won without a showdown after betting, holding nothing (high card). */
  bluffWin: boolean;
  /** Chips you have now, compared with what the game started you with. */
  stack: number;
  startingStack: number;
  /** All the bots at the table are on Hard. */
  allHard: boolean;
  variantId: string;
  tournamentWon: boolean;
}

export interface Achievement {
  id: string;
  icon: string;
  name: string;
  description: string;
  check: (p: PlayerProfile, f: HandFacts | null) => boolean;
}

const VARIANTS = ['holdem', 'short-deck', 'omaha', 'omaha-hilo', 'stud', 'draw'];

export const ACHIEVEMENTS: Achievement[] = [
  { id: 'first-pot', icon: '🥇', name: 'First Blood', description: 'Win your first pot.', check: (p) => p.handsWon >= 1 },
  { id: 'hands-100', icon: '🪑', name: 'Regular Seat', description: 'Play 100 hands.', check: (p) => p.handsPlayed >= 100 },
  { id: 'hands-1000', icon: '🏛', name: 'Part of the Furniture', description: 'Play 1,000 hands.', check: (p) => p.handsPlayed >= 1000 },
  { id: 'showdowns-25', icon: '🃏', name: 'Show Me', description: 'Win 25 showdowns.', check: (p) => p.showdownsWon >= 25 },
  { id: 'big-pot', icon: '💰', name: 'Big Pot', description: 'Win a pot worth 50 big blinds or more.', check: (_p, f) => !!f && f.won >= 50 * f.bigBlind },
  { id: 'monster-pot', icon: '🐳', name: 'Monster Pot', description: 'Win a pot worth 150 big blinds or more.', check: (_p, f) => !!f && f.won >= 150 * f.bigBlind },
  { id: 'streak-5', icon: '🔥', name: 'On Fire', description: 'Win 5 hands in a row.', check: (p) => p.bestStreak >= 5 },
  { id: 'bluff', icon: '🎭', name: 'Stone Cold Bluff', description: 'Bet with nothing and make everyone fold.', check: (_p, f) => !!f?.bluffWin },
  { id: 'flush', icon: '🌊', name: 'Flush Rush', description: 'Win a showdown with a flush.', check: (_p, f) => f?.showdownWin === HandCategory.Flush },
  { id: 'full-house', icon: '🏠', name: 'Full House Party', description: 'Win a showdown with a full house.', check: (_p, f) => f?.showdownWin === HandCategory.FullHouse },
  { id: 'quads', icon: '🍀', name: 'Four of a Kind', description: 'Win a showdown with four of a kind.', check: (_p, f) => f?.showdownWin === HandCategory.FourOfAKind },
  { id: 'straight-flush', icon: '⚡', name: 'Lightning', description: 'Win a showdown with a straight flush.', check: (_p, f) => f?.showdownWin === HandCategory.StraightFlush },
  { id: 'royal', icon: '👑', name: 'Royalty', description: 'Win with a royal flush.', check: (_p, f) => !!f?.royal },
  { id: 'double-up', icon: '✌️', name: 'Double Up', description: 'Double your starting chips in a game.', check: (_p, f) => !!f && f.stack >= 2 * f.startingStack },
  { id: 'shark-slayer', icon: '🦈', name: 'Shark Slayer', description: 'Be up 50 big blinds in a game where every bot is on Hard.', check: (_p, f) => !!f && f.allHard && f.stack >= f.startingStack + 50 * f.bigBlind },
  { id: 'tournament', icon: '🏆', name: 'Champion', description: 'Win a tournament.', check: (p) => p.tournamentsWon >= 1 },
  { id: 'all-games', icon: '🎲', name: 'Card Shark', description: 'Win a hand in every game: Hold\'em, Short Deck, Omaha, Hi-Lo, Stud and Draw.', check: (p) => VARIANTS.every((v) => (p.byGame[v]?.won ?? 0) > 0) },
  { id: 'regulars', icon: '👋', name: 'Know the Room', description: 'Play with 12 different regulars.', check: (p) => Object.keys(p.rivals).length >= 12 },
  { id: 'nemesis', icon: '😈', name: 'Arch-Nemesis', description: 'Have a regular win most of your showdowns against them.', check: (p) => Object.values(p.rivals).some((r) => rivalryLabel(r)?.label === 'Nemesis') },
  { id: 'tells', icon: '🕵️', name: 'Tell Reader', description: 'See 10 tells and the cards behind them.', check: (p) => Object.values(p.tellNotes).flatMap((m) => Object.values(m)).reduce((a, n) => a + n.strong + n.weak, 0) >= 10 },
  { id: 'student', icon: '🎓', name: 'Good Student', description: 'Make 50 decisions the coach rates as good.', check: (p) => p.coachGrades.good >= 50 },
  { id: 'shark-title', icon: '⭐', name: 'Shark', description: 'Reach a rating of 1,250.', check: (p) => p.peakRating >= 1250 },
  { id: 'legend-title', icon: '🌟', name: 'Legend', description: 'Reach a rating of 1,600.', check: (p) => p.peakRating >= 1600 },
];

/** Achievements newly earned by this profile (and marks them as earned). */
export function checkAchievements(p: PlayerProfile, facts: HandFacts | null): Achievement[] {
  const fresh = ACHIEVEMENTS.filter((a) => !p.achievements[a.id] && a.check(p, facts));
  for (const a of fresh) p.achievements[a.id] = Date.now();
  return fresh;
}

export function allHardTable(seats: { meta?: unknown }[]): boolean {
  const bots = seats.filter((s) => s.meta);
  return bots.length > 0 && bots.every((s) => (s.meta as BotMeta).difficulty === 'hard');
}

// ---------------------------------------------------------------- tables

export interface TablePreset {
  id: string;
  icon: string;
  name: string;
  blurb: string;
  /** Peak rating needed to sit down. */
  minRating: number;
  settings: Partial<GameSettings>;
}

/** Tables that open up as your best-ever rating climbs (so a bad night never locks you out again). */
export const TABLES: TablePreset[] = [
  { id: 'kitchen', icon: '🍕', name: 'Kitchen Table', blurb: '3 easy bots, $1/$2', minRating: 0, settings: { opponents: 3, difficulty: 'easy', smallBlind: 1, bigBlind: 2, startingStack: 500 } },
  { id: 'card-room', icon: '🃏', name: 'Card Room', blurb: '5 medium bots, $5/$10', minRating: 0, settings: { opponents: 5, difficulty: 'medium', smallBlind: 5, bigBlind: 10, startingStack: 1000 } },
  { id: 'riverboat', icon: '🚢', name: 'Riverboat', blurb: '6 mixed bots, $10/$20, $2,000', minRating: 1050, settings: { opponents: 6, difficulty: 'mixed', smallBlind: 10, bigBlind: 20, startingStack: 2000 } },
  { id: 'high-rollers', icon: '💎', name: 'High Rollers', blurb: '5 hard bots, $25/$50, $5,000', minRating: 1150, settings: { opponents: 5, difficulty: 'hard', smallBlind: 25, bigBlind: 50, startingStack: 5000 } },
  { id: 'shark-tank', icon: '🦈', name: 'Shark Tank', blurb: 'Heads-up vs 1 hard bot, $50/$100', minRating: 1250, settings: { opponents: 1, difficulty: 'hard', smallBlind: 50, bigBlind: 100, startingStack: 10000 } },
  { id: 'legends', icon: '🌟', name: 'Legends Lounge', blurb: '6 hard bots, tournament, $10,000, blinds up every 8 hands', minRating: 1400, settings: { opponents: 6, difficulty: 'hard', mode: 'tournament', smallBlind: 50, bigBlind: 100, startingStack: 10000, handsPerLevel: 8 } },
];

// Every table is open; the rating is a suggestion of who it suits.
export const tableUnlocked = (_t: TablePreset, _p: PlayerProfile) => true;
/** Who a table suits, from its suggested rating. */
export function tableLevel(t: TablePreset): string {
  if (t.minRating >= 1400) return 'For masters';
  if (t.minRating >= 1250) return 'For experts';
  if (t.minRating >= 1150) return 'For advanced players';
  if (t.minRating >= 1050) return 'For intermediate players';
  return 'For everyone';
}
