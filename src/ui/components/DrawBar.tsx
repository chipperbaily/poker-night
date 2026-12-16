import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Card, rankName } from '../../engine';
import { CardView } from './CardView';

/** Five Card Draw: tap the cards you want to throw away, then draw. */
export function DrawBar({ cards, maxDiscard, onDraw, suggest }: { cards: Card[]; maxDiscard: number; onDraw: (discard: number[]) => void; suggest?: number[] | null }) {
  const [picked, setPicked] = useState<number[]>([]);
  const toggle = (k: number) =>
    setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : p.length < maxDiscard ? [...p, k] : p));
  // On big screens the coach also shows in the table's lower-right corner (the copy here is hidden there by CSS).
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => setSlot(document.getElementById('draw-coach-slot')), [suggest]);
  const coachBox = suggest ? (
    <div className="coach coach-draw">
      <span className="coach-label">🎓 Coach</span>
      <span className="coach-reason">
        {suggest.length === 0
          ? 'Stand pat: your hand is already made.'
          : `Throw away ${suggest.map((k) => `the ${rankName(cards[k].rank)}`).join(', ')} and keep the rest.`}
      </span>
      {suggest.length > 0 && (
        <button className="chip-btn" onClick={() => setPicked(suggest.slice(0, maxDiscard))}>
          Pick these
        </button>
      )}
    </div>
  ) : null;
  return (
    <div className="action-bar draw-bar">
      <div className="draw-hint">Tap the cards you want to throw away. You get new ones in their place.</div>
      {slot && coachBox && createPortal(coachBox, slot)}
      {suggest && (
        <div className="coach coach-draw coach-draw-inline">
          <span className="coach-label">🎓 Coach</span>
          <span className="coach-reason">
            {suggest.length === 0
              ? 'Stand pat: your hand is already made.'
              : `Throw away ${suggest.map((k) => `the ${rankName(cards[k].rank)}`).join(', ')} and keep the rest.`}
          </span>
          {suggest.length > 0 && (
            <button className="chip-btn" onClick={() => setPicked(suggest.slice(0, maxDiscard))}>
              Pick these
            </button>
          )}
        </div>
      )}
      <div className="draw-cards">
        {cards.map((c, k) => (
          <CardView key={`${c.rank}${c.suit}`} card={c} size="lg" selected={picked.includes(k)} onClick={() => toggle(k)} />
        ))}
      </div>
      <div className="action-buttons">
        <button className={`btn btn-call ${suggest && suggest.length === 0 ? 'coach-pick' : ''}`} onClick={() => onDraw([])}>
          Stand pat
        </button>
        <button className="btn btn-raise" disabled={!picked.length} onClick={() => onDraw(picked)}>
          {picked.length ? `Draw ${picked.length}` : 'Pick cards to draw'}
        </button>
      </div>
    </div>
  );
}
