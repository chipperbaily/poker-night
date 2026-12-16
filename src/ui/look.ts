/**
 * Table themes and card backs. Some are open from the start; the rest unlock
 * with achievements. Stored per device, applied as classes on <html>.
 */
import type { PlayerProfile } from '../session';

export interface LookOption {
  id: string;
  name: string;
  /** Achievements needed to unlock (0 = always open). */
  needs: number;
  /** Or: the best rating you've reached (peak) needed to unlock. */
  minRating?: number;
  /** Small CSS background used for the swatch in Settings. */
  swatch: string;
}

export const THEMES: LookOption[] = [
  { id: 'classic', name: 'Classic green', needs: 0, swatch: '#146b45' },
  { id: 'ocean', name: 'Ocean blue', needs: 0, swatch: '#1b5f8c' },
  { id: 'vegas', name: 'Vegas red', needs: 3, swatch: '#8c1f2b' },
  { id: 'midnight', name: 'Midnight', needs: 6, swatch: '#2c2350' },
  { id: 'gold', name: 'High roller gold', needs: 10, swatch: '#6b5418' },
  { id: 'shark', name: 'Shark tank', needs: 0, minRating: 1250, swatch: '#0d5560' },
  { id: 'pro', name: 'Pro tour', needs: 0, minRating: 1400, swatch: '#3a1f5c' },
  { id: 'legend', name: 'Legend', needs: 0, minRating: 1600, swatch: '#101010' },
];

export const BACKS: LookOption[] = [
  { id: 'red', name: 'Red', needs: 0, swatch: 'repeating-linear-gradient(45deg, #8b1d2c 0 4px, #a4283a 4px 8px)' },
  { id: 'blue', name: 'Blue', needs: 0, swatch: 'repeating-linear-gradient(45deg, #1d3f8b 0 4px, #2851a4 4px 8px)' },
  { id: 'green', name: 'Lucky green', needs: 2, swatch: 'repeating-linear-gradient(-45deg, #17603c 0 4px, #1f7a4c 4px 8px)' },
  { id: 'black', name: 'Black diamond', needs: 5, swatch: 'repeating-linear-gradient(45deg, #111 0 5px, #2a2a2a 5px 10px)' },
  { id: 'royal', name: 'Royal gold', needs: 12, swatch: 'repeating-linear-gradient(45deg, #6b4f12 0 4px, #b8902d 4px 8px)' },
  { id: 'grinder', name: 'Grinder steel', needs: 0, minRating: 1100, swatch: 'repeating-linear-gradient(90deg, #4a5560 0 3px, #6b7884 3px 6px)' },
  { id: 'shark', name: 'Shark fin', needs: 0, minRating: 1250, swatch: 'repeating-linear-gradient(135deg, #0d5560 0 5px, #14808f 5px 10px)' },
  { id: 'legend', name: 'Legend crest', needs: 0, minRating: 1600, swatch: 'repeating-linear-gradient(45deg, #101010 0 4px, #c9a227 4px 6px)' },
];

const THEME_KEY = 'holdem.theme';
const BACK_KEY = 'holdem.back';

export const earnedCount = (p: PlayerProfile) => Object.keys(p.achievements ?? {}).length;
export const isUnlocked = (o: LookOption, p: PlayerProfile) => earnedCount(p) >= o.needs && p.peakRating >= (o.minRating ?? 0);

export function getTheme(): string {
  return localStorage.getItem(THEME_KEY) ?? 'classic';
}
export function getBack(): string {
  return localStorage.getItem(BACK_KEY) ?? 'red';
}

function swapClass(prefix: string, id: string) {
  const el = document.documentElement;
  for (const c of [...el.classList]) if (c.startsWith(prefix)) el.classList.remove(c);
  el.classList.add(prefix + id);
}

export function applyTheme(id = getTheme()) {
  localStorage.setItem(THEME_KEY, id);
  swapClass('theme-', id);
}
export function applyBack(id = getBack()) {
  localStorage.setItem(BACK_KEY, id);
  swapClass('back-', id);
}
