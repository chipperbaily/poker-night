/** Splash text for each new street, with some variety and a word on the board texture. */
import { Card, rankName } from '../engine';

const NAMES: Record<string, string[]> = {
  flop: ['THE FLOP', 'HERE COMES THE FLOP', 'FLOP!'],
  turn: ['THE TURN', 'TURN CARD'],
  river: ['THE RIVER', 'DOWN THE RIVER'],
  // Seven Card Stud
  fourth: ['FOURTH STREET', '4TH STREET'],
  fifth: ['FIFTH STREET', '5TH STREET'],
  sixth: ['SIXTH STREET', '6TH STREET'],
  seventh: ['SEVENTH STREET', 'DOWN AND DIRTY', 'THE RIVER'],
  // Five Card Draw
  draw: ['THE DRAW', 'CARDS?', 'TIME TO DRAW'],
  // Triple draw games
  draw1: ['FIRST DRAW', 'CARDS?'],
  draw2: ['SECOND DRAW', 'TWO DRAWS DOWN'],
  draw3: ['LAST DRAW', 'FINAL DRAW'],
  // Pass the Trash
  pass: ['PASS THE TRASH!', 'TIME TO PASS'],
  roll1: ['ROLL ONE', 'FIRST ROLL-UP'],
  roll2: ['ROLL TWO', 'SECOND ROLL-UP'],
  roll3: ['ROLL THREE', 'THIRD ROLL-UP'],
  roll4: ['LAST ROLL-UP', 'ROLL FOUR'],
};

/** Pick a name; varies from hand to hand but stays the same for one street. */
export function streetSplash(street: string, handNumber: number): string {
  const opts = NAMES[street] ?? [street.toUpperCase()];
  return opts[(handNumber * 7 + street.length) % opts.length];
}

/** A short read of the board, e.g. "Monotone board: three hearts" or "The board pairs!" */
export function boardTexture(board: Card[], newCards: Card[]): string | null {
  const suits = new Map<string, number>();
  for (const c of board) suits.set(c.suit, (suits.get(c.suit) ?? 0) + 1);
  const maxSuit = Math.max(...suits.values());
  const ranks = board.map((c) => c.rank);
  const sorted = [...new Set(ranks)].sort((a, b) => a - b);
  const paired = sorted.length < ranks.length;

  if (board.length === 3) {
    if (ranks[0] === ranks[1] && ranks[1] === ranks[2]) return `Trips on the flop: three ${rankName(ranks[0], true)}!`;
    if (maxSuit === 3) return 'Monotone flop: all one suit. Flushes are possible!';
    if (paired) return 'A paired flop';
    const span = sorted[2] - sorted[0];
    if (span <= 4) return 'A connected flop. Straight draws everywhere';
    if (maxSuit === 2) return 'Two-tone flop: flush draws are out there';
    return sorted[2] >= 14 ? 'Ace-high rainbow flop' : 'Rainbow flop: no flush draws';
  }
  const card = newCards[0];
  if (!card) return null;
  const before = board.slice(0, board.length - newCards.length);
  const lastStreet = board.length >= 5;
  if (ranks.filter((r) => r === card.rank).length >= 2) return `The board pairs ${rankName(card.rank, true)}. Full houses possible!`;
  const sameSuit = suits.get(card.suit) ?? 0;
  if (sameSuit >= 4) return 'Four to a flush on board!';
  if (sameSuit === 3) return 'Three to a flush on board. A flush is possible!';
  if (straightRun(ranks) >= 4 && straightRun(before.map((c) => c.rank)) < 4) return 'Four to a straight on board!';
  if (straightRun(ranks) >= 3 && straightRun(before.map((c) => c.rank)) < 3) return lastStreet ? 'Three to a straight: straights are possible now' : 'Straight draws open up: three cards close together on board';
  if (!lastStreet && sameSuit === 2) return 'A second card of that suit: flush draws are possible now';
  if (card.rank >= 12 && card.rank > Math.max(...before.map((c) => c.rank))) return `An overcard: ${rankName(card.rank)}`;
  return lastStreet ? 'A blank on the river: the board stays the same' : 'A blank: the board stays about the same';
}

/** Most board ranks that fit in one five-card straight window (aces count high and low). */
function straightRun(ranks: number[]): number {
  const set = new Set(ranks.flatMap((r) => (r === 14 ? [14, 1] : [r])));
  let best = 0;
  for (let lo = 1; lo <= 10; lo++) {
    let n = 0;
    for (let r = lo; r <= lo + 4; r++) if (set.has(r)) n++;
    best = Math.max(best, n);
  }
  return best;
}

