/** Splash text for each new street, with some variety and a word on the board texture. */
import { Card, rankName } from '../engine';

const NAMES: Record<string, string[]> = {
  flop: ['THE FLOP', 'HERE COMES THE FLOP', 'FLOP!'],
  turn: ['THE TURN', 'FOURTH STREET', 'TURN CARD'],
  river: ['THE RIVER', 'FIFTH STREET', 'DOWN THE RIVER'],
  // Seven Card Stud
  fourth: ['FOURTH STREET', '4TH STREET'],
  fifth: ['FIFTH STREET', '5TH STREET'],
  sixth: ['SIXTH STREET', '6TH STREET'],
  seventh: ['SEVENTH STREET', 'DOWN AND DIRTY', 'THE RIVER'],
  // Five Card Draw
  draw: ['THE DRAW', 'CARDS?', 'TIME TO DRAW'],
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
  if (ranks.filter((r) => r === card.rank).length >= 2) return `The board pairs ${rankName(card.rank, true)}. Full houses possible!`;
  if ((suits.get(card.suit) ?? 0) >= 3 && maxSuit === suits.get(card.suit)) {
    return (suits.get(card.suit) ?? 0) === 3 ? 'Three to a flush on board. A flush is possible!' : 'Four to a flush on board!';
  }
  // Four ranks within a five-card window means a straight is close.
  for (let lo = 1; lo <= 10; lo++) {
    const inWin = sorted.filter((r) => (r >= lo && r <= lo + 4) || (lo === 1 && r === 14)).length;
    if (inWin >= 4) return 'Four to a straight on board!';
  }
  if (card.rank >= 13 && card.rank > Math.max(...ranks.filter((_, i) => i !== ranks.length - 1))) return `An overcard: ${rankName(card.rank)}`;
  return street(board.length) === 'river' ? 'A blank on the river' : 'A brick. Nothing much changes';
}

const street = (n: number) => (n >= 5 ? 'river' : n === 4 ? 'turn' : 'flop');
