/**
 * Tells: little habits a bot shows when it bets or raises. Each regular has
 * one habit for strong hands and another for weak ones, always the same, so
 * you can learn them. Easy bots are honest about it; hard bots hide it well
 * and often show the wrong one.
 */
import { Card, cardToInt, getVariant, HandCategory, isStudGame, WildRule } from '../engine';
import { CAST } from './cast';
import { startPercentile } from './games';
import type { Difficulty } from './types';

export interface Cue {
  id: string;
  icon: string;
  text: string;
}

export const CUES: Cue[] = [
  { id: 'fidget', icon: '🫨', text: 'fidgets with their chips' },
  { id: 'still', icon: '🗿', text: 'goes very still' },
  { id: 'chatty', icon: '💬', text: 'gets chatty' },
  { id: 'quiet', icon: '🤐', text: 'goes quiet' },
  { id: 'snap', icon: '⚡', text: 'bets instantly' },
  { id: 'tank', icon: '⏳', text: 'thinks a long time first' },
  { id: 'stare', icon: '👀', text: 'stares you down' },
  { id: 'away', icon: '🙈', text: 'looks away' },
  { id: 'smile', icon: '🙂', text: 'cracks a small smile' },
  { id: 'sigh', icon: '😮‍💨', text: 'sighs' },
  { id: 'stack', icon: '🪙', text: 'restacks their chips' },
  { id: 'glance', icon: '👁️', text: 'glances back at their cards' },
];

export type Strength = 'strong' | 'weak';

export function getCue(id: string): Cue | undefined {
  return CUES.find((c) => c.id === id);
}

/** The two habits of a regular: one when strong, one when weak. */
export function habitsOf(castId: string): { strong: Cue; weak: Cue } {
  const k = Math.max(0, CAST.findIndex((c) => c.id === castId));
  const strong = CUES[(k * 5) % CUES.length];
  let weak = CUES[(k * 5 + 7) % CUES.length];
  if (weak === strong) weak = CUES[(k * 5 + 1) % CUES.length];
  return { strong, weak };
}

/** How often the cue matches the truth when one shows. */
const HONESTY: Record<Difficulty, number> = { easy: 0.9, medium: 0.75, hard: 0.6 };

/** A rough read of a hand as clearly strong, clearly weak, or neither (null). */
export function handStrength(variantId: string, hole: Card[], board: Card[], streetIndex: number, wild?: WildRule | null): Strength | null {
  const v = getVariant(variantId);
  // Lowball: judge the hand as it stands (how low it is) at any point; Stud-style games on the first three cards.
  if ((streetIndex === 0 && !isStudGame(v)) || v.lowball) {
    const p = startPercentile(variantId, (v.lowball && isStudGame(v) ? hole.slice(0, 3) : hole).map(cardToInt), wild);
    if (v.lowball && hole.length >= 5) {
      const e = v.bestHand(hole, board);
      const top = e.tiebreak[0];
      if (v.id === 'badugi') return e.cards.length === 4 && top <= 9 ? 'strong' : e.cards.length <= 2 ? 'weak' : null;
      return e.category === HandCategory.HighCard && top <= 8 ? 'strong' : e.category !== HandCategory.HighCard || top >= 11 ? 'weak' : null;
    }
    if (v.id === 'badugi' && hole.length === 4) {
      const e = v.bestHand(hole, board);
      return e.cards.length === 4 && e.tiebreak[0] <= 9 ? 'strong' : e.cards.length <= 2 ? 'weak' : null;
    }
    return p >= 0.85 ? 'strong' : p <= 0.4 ? 'weak' : null;
  }
  if (hole.length + board.length < 5) return null;
  try {
    const cat = getVariant(variantId).bestHand(hole, board, wild).category;
    return cat >= HandCategory.TwoPair ? 'strong' : cat <= HandCategory.HighCard ? 'weak' : null;
  } catch {
    return null;
  }
}

/**
 * Maybe show a tell as a bot bets or raises. `roll` gives numbers in [0, 1).
 * Returns the cue shown and the truth behind it, or null for no tell.
 */
export function pickTell(castId: string | undefined, difficulty: Difficulty, strength: Strength | null, roll: () => number): Cue | null {
  if (!castId || !strength) return null;
  if (roll() > 0.6) return null; // not every time
  const h = habitsOf(castId);
  const honest = roll() < HONESTY[difficulty];
  return strength === 'strong' ? (honest ? h.strong : h.weak) : honest ? h.weak : h.strong;
}
