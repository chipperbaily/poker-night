import { useState } from 'react';
import { Card } from '../../engine';
import { CardView } from './CardView';

/** Five Card Draw: tap the cards you want to throw away, then draw. */
export function DrawBar({ cards, maxDiscard, onDraw }: { cards: Card[]; maxDiscard: number; onDraw: (discard: number[]) => void }) {
  const [picked, setPicked] = useState<number[]>([]);
  const toggle = (k: number) =>
    setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : p.length < maxDiscard ? [...p, k] : p));
  return (
    <div className="action-bar draw-bar">
      <div className="draw-hint">Tap the cards you want to throw away. You get new ones in their place.</div>
      <div className="draw-cards">
        {cards.map((c, k) => (
          <CardView key={`${c.rank}${c.suit}`} card={c} size="lg" selected={picked.includes(k)} onClick={() => toggle(k)} />
        ))}
      </div>
      <div className="action-buttons">
        <button className="btn btn-call" onClick={() => onDraw([])}>
          Stand pat
        </button>
        <button className="btn btn-raise" disabled={!picked.length} onClick={() => onDraw(picked)}>
          {picked.length ? `Draw ${picked.length}` : 'Pick cards to draw'}
        </button>
      </div>
    </div>
  );
}
