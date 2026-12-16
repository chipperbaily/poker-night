/** Display preferences that belong to this device, not to a saved game. */
export type DeckStyle = 'four-color' | 'classic';

const DECK_KEY = 'holdem.deckStyle';

export function getDeckStyle(): DeckStyle {
  return localStorage.getItem(DECK_KEY) === 'classic' ? 'classic' : 'four-color';
}

/** Four-color deck: spades black, hearts red, diamonds blue, clubs green. */
export function applyDeckStyle(style: DeckStyle = getDeckStyle()) {
  localStorage.setItem(DECK_KEY, style);
  document.documentElement.classList.toggle('deck-4', style === 'four-color');
}

const PEEK_KEY = 'holdem.peekFolds';
/** Show what the winner had when everyone else folded (normally it stays hidden). */
export const getPeekAlways = () => localStorage.getItem(PEEK_KEY) === '1';
export const setPeekAlways = (on: boolean) => localStorage.setItem(PEEK_KEY, on ? '1' : '0');
