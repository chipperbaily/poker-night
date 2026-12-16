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
  /** How they talk at the table (for chat only). */
  voice: string;
}

export const PERSONALITIES: Personality[] = [
  { id: 'rock', name: 'Rock', style: 'Tight and cautious', avatar: '🪨', tightness: 0.85, aggression: 0.3, bluff: 0.03, stickiness: 0.3, voice: 'quiet and dry, very few words' },
  { id: 'shark', name: 'Shark', style: 'Tight and aggressive', avatar: '🦈', tightness: 0.7, aggression: 0.75, bluff: 0.15, stickiness: 0.45, voice: 'cool, confident, quietly needles people' },
  { id: 'maniac', name: 'Maniac', style: 'Loose and wild', avatar: '🔥', tightness: 0.2, aggression: 0.9, bluff: 0.35, stickiness: 0.55, voice: 'loud, hyper, loves action' },
  { id: 'station', name: 'Calling Station', style: 'Loose, calls a lot', avatar: '📞', tightness: 0.3, aggression: 0.15, bluff: 0.03, stickiness: 0.9, voice: 'friendly and curious, always "had to see it"' },
  { id: 'professor', name: 'Professor', style: 'Balanced and patient', avatar: '🎓', tightness: 0.6, aggression: 0.55, bluff: 0.12, stickiness: 0.5, voice: 'analytical, quotes odds and percentages' },
  { id: 'gambler', name: 'Gambler', style: 'Loves a draw', avatar: '🎲', tightness: 0.4, aggression: 0.6, bluff: 0.22, stickiness: 0.7, voice: 'superstitious, talks about luck and hot streaks' },
  { id: 'cowboy', name: 'Cowboy', style: 'Loose and fearless', avatar: '🤠', tightness: 0.35, aggression: 0.8, bluff: 0.25, stickiness: 0.5, voice: 'brash Texan with folksy sayings' },
  { id: 'trickster', name: 'Trickster', style: 'Sets traps, hard to read', avatar: '🃏', tightness: 0.55, aggression: 0.45, bluff: 0.2, stickiness: 0.5, voice: 'sly and teasing, hints at tricks' },
  { id: 'rookie', name: 'Rookie', style: 'Nervous, calls too much', avatar: '🐣', tightness: 0.35, aggression: 0.2, bluff: 0.05, stickiness: 0.75, voice: 'nervous and excitable, new to poker' },
  { id: 'grump', name: 'Grump', style: 'Tight and grumpy', avatar: '😠', tightness: 0.8, aggression: 0.5, bluff: 0.06, stickiness: 0.35, voice: 'grumbles about bad luck and bad players' },
  { id: 'zen', name: 'Zen Master', style: 'Calm and steady', avatar: '🧘', tightness: 0.62, aggression: 0.5, bluff: 0.14, stickiness: 0.45, voice: 'calm, speaks in short proverbs' },
  { id: 'hustler', name: 'Hustler', style: 'Chatty bluffer', avatar: '🕶️', tightness: 0.45, aggression: 0.7, bluff: 0.4, stickiness: 0.4, voice: 'smooth talker, trash-talks playfully' },
];

export function getPersonality(id: string): Personality {
  return PERSONALITIES.find((p) => p.id === id) ?? PERSONALITIES[4];
}
