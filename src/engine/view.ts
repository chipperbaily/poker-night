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
    if (i !== seat && !revealed.has(i)) p.holeCards = [];
  });
  if (v.hand) v.hand.deck = [];
  v.rngState = 0;
  return v;
}
