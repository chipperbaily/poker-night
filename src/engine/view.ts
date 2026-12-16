import { GameState } from './types';

/**
 * What one player is allowed to know. Bots ONLY ever receive this view, so
 * they cannot see the deck or other players' hole cards. Cards shown at
 * showdown stay visible because every player at a real table saw them.
 */
export function getPlayerView(s: GameState, seat: number): GameState {
  const v = structuredClone(s);
  const revealed = new Set(v.hand?.result?.hands.map((x) => x.seat) ?? []);
  v.seats.forEach((p, i) => {
    if (i === seat || revealed.has(i)) return;
    // Stud: face-up cards are public; everything else is hidden.
    p.holeCards = p.faceUp ? p.holeCards.filter((_, k) => p.faceUp![k]) : [];
    if (p.faceUp) p.faceUp = p.holeCards.map(() => true);
  });
  if (v.hand) {
    v.hand.deck = [];
    v.hand.discards = [];
    // Pass the Trash: which cards others picked to pass stays secret.
    if (v.hand.passPicks) v.hand.passPicks = v.hand.passPicks.map((x, i) => (i === seat ? x : null));
  }
  v.rngState = 0;
  return v;
}
