import type { ReactNode } from 'react';
import type { Suit } from '../../engine';

/**
 * Drawn suit shapes. Font symbols make ♠ and ♣ look alike at small sizes, so
 * each suit gets a clearly different outline: a round three-leaf club, a
 * pointed spade, a tall narrow diamond and a wide heart.
 */
const PATHS: Record<Suit, ReactNode> = {
  c: (
    <>
      <circle cx="12" cy="6.6" r="4.7" />
      <circle cx="6.4" cy="13.4" r="4.7" />
      <circle cx="17.6" cy="13.4" r="4.7" />
      <path d="M10.6 11 h2.8 l1.6 11 h-6 z" />
    </>
  ),
  s: (
    <path d="M12 1.5C9.6 6 3 9 3 14.2c0 3 2.3 4.8 4.8 4.8 1.6 0 2.9-.8 3.5-1.8L9.8 22.5h4.4l-1.5-5.3c.6 1 1.9 1.8 3.5 1.8 2.5 0 4.8-1.8 4.8-4.8C21 9 14.4 6 12 1.5z" />
  ),
  h: (
    <path d="M12 21.5S2.5 15 2.5 8.6C2.5 5.5 4.9 3.3 7.8 3.3c1.9 0 3.4 1 4.2 2.5.8-1.5 2.3-2.5 4.2-2.5 2.9 0 5.3 2.2 5.3 5.3C21.5 15 12 21.5 12 21.5z" />
  ),
  d: <path d="M12 1 L19 12 L12 23 L5 12 Z" />,
};

export function SuitIcon({ suit }: { suit: Suit }) {
  return (
    <svg className="suit-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      {PATHS[suit]}
    </svg>
  );
}
