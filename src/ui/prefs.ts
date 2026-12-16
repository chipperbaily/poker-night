/** Display preferences that belong to this device, not to a saved game. */
export type DeckStyle = 'four-color' | 'classic';

// A new key: the old one saved the four-color default automatically, so it can't tell a real choice.
const DECK_KEY = 'holdem.deck';

/** Classic red and black unless the four-color deck was picked in Settings. */
export function getDeckStyle(): DeckStyle {
  return localStorage.getItem(DECK_KEY) === 'four-color' ? 'four-color' : 'classic';
}

/** Four-color deck: spades black, hearts red, diamonds blue, clubs green. */
export function applyDeckStyle(style?: DeckStyle) {
  if (style) localStorage.setItem(DECK_KEY, style);
  else style = getDeckStyle();
  document.documentElement.classList.toggle('deck-4', style === 'four-color');
}

const PEEK_KEY = 'holdem.peekFolds';
/** Show what the winner had when everyone else folded (normally it stays hidden). */
export const getPeekAlways = () => localStorage.getItem(PEEK_KEY) === '1';
export const setPeekAlways = (on: boolean) => localStorage.setItem(PEEK_KEY, on ? '1' : '0');

const REAL_KEY = 'holdem.realTable';
/** Real table mode: no hand strip, odds, suggestions, board notes or coach. Just you and the cards. */
export const getRealTable = () => localStorage.getItem(REAL_KEY) === '1';
export function setRealTable(on: boolean) {
  localStorage.setItem(REAL_KEY, on ? '1' : '0');
  applyRealTable();
}
/** Hints are hidden with one class on the page. */
export const applyRealTable = () => document.documentElement.classList.toggle('real-table', getRealTable());

const COACH_KEY = 'holdem.coach';
/** Coach mode: show win chance, pot odds and a suggested play on your turn. */
export const getCoachOn = () => localStorage.getItem(COACH_KEY) === '1';
export const setCoachOn = (on: boolean) => localStorage.setItem(COACH_KEY, on ? '1' : '0');

const BANNER_KEY = 'holdem.streetBanner';
/** The "THE TURN" banner in the corner when a new card comes. On unless turned off; never in real table mode. */
export const getStreetBanner = () => localStorage.getItem(BANNER_KEY) !== '0';
export function setStreetBanner(on: boolean) {
  localStorage.setItem(BANNER_KEY, on ? '1' : '0');
  applyStreetBanner();
}
export const applyStreetBanner = () => document.documentElement.classList.toggle('no-street-banner', !getStreetBanner());
