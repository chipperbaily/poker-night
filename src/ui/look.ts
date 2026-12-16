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
  /** Small CSS background used for the swatch in Settings. */
  swatch: string;
}

export const THEMES: LookOption[] = [
  { id: 'classic', name: 'Classic green', needs: 0, swatch: '#146b45' },
  { id: 'ocean', name: 'Ocean blue', needs: 0, swatch: '#1b5f8c' },
  { id: 'vegas', name: 'Vegas red', needs: 3, swatch: '#8c1f2b' },
  { id: 'midnight', name: 'Midnight', needs: 6, swatch: '#2c2350' },
  { id: 'gold', name: 'High roller gold', needs: 10, swatch: '#6b5418' },
];

export const BACKS: LookOption[] = [
  { id: 'red', name: 'Red', needs: 0, swatch: 'repeating-linear-gradient(45deg, #8b1d2c 0 4px, #a4283a 4px 8px)' },
  { id: 'blue', name: 'Blue', needs: 0, swatch: 'repeating-linear-gradient(45deg, #1d3f8b 0 4px, #2851a4 4px 8px)' },
  { id: 'green', name: 'Lucky green', needs: 2, swatch: 'repeating-linear-gradient(-45deg, #17603c 0 4px, #1f7a4c 4px 8px)' },
  { id: 'black', name: 'Black diamond', needs: 5, swatch: 'repeating-linear-gradient(45deg, #111 0 5px, #2a2a2a 5px 10px)' },
  { id: 'royal', name: 'Royal gold', needs: 12, swatch: 'repeating-linear-gradient(45deg, #6b4f12 0 4px, #b8902d 4px 8px)' },
];

const THEME_KEY = 'holdem.theme';
const BACK_KEY = 'holdem.back';

export const earnedCount = (p: PlayerProfile) => Object.keys(p.achievements ?? {}).length;
export const isUnlocked = (o: LookOption, p: PlayerProfile) => earnedCount(p) >= o.needs;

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
