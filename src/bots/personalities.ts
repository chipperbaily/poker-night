export interface Personality {
  id: string;
  name: string;
  /** Shown in the UI. */
  style: string;
  avatar: string;
  /** 0 = plays almost anything, 1 = only premium hands. */
  tightness: number;
  /** 0 = passive (checks/calls), 1 = bets and raises a lot. */
  aggression: number;
  /** Chance to bluff when a bluff spot comes up. */
  bluff: number;
  /** 0 = folds easily, 1 = calls down light. */
  stickiness: number;
}

export const PERSONALITIES: Personality[] = [
  { id: 'rock', name: 'Rock', style: 'Tight and cautious', avatar: '🪨', tightness: 0.85, aggression: 0.3, bluff: 0.03, stickiness: 0.3 },
  { id: 'shark', name: 'Shark', style: 'Tight and aggressive', avatar: '🦈', tightness: 0.7, aggression: 0.75, bluff: 0.15, stickiness: 0.45 },
  { id: 'maniac', name: 'Maniac', style: 'Loose and wild', avatar: '🔥', tightness: 0.2, aggression: 0.9, bluff: 0.35, stickiness: 0.55 },
  { id: 'station', name: 'Calling Station', style: 'Loose, calls a lot', avatar: '📞', tightness: 0.3, aggression: 0.15, bluff: 0.03, stickiness: 0.9 },
  { id: 'professor', name: 'Professor', style: 'Balanced and patient', avatar: '🎓', tightness: 0.6, aggression: 0.55, bluff: 0.12, stickiness: 0.5 },
  { id: 'gambler', name: 'Gambler', style: 'Loves a draw', avatar: '🎲', tightness: 0.4, aggression: 0.6, bluff: 0.22, stickiness: 0.7 },
];

export function getPersonality(id: string): Personality {
  return PERSONALITIES.find((p) => p.id === id) ?? PERSONALITIES[4];
}
