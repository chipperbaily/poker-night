import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Card, DrawTurn, rankName } from '../../engine';
import { CardView } from './CardView';

/**
 * Picking cards: swap them (draw games), throw one away (Pineapple) or pass them
 * left (Pass the Trash). Tap the cards, then confirm.
 */
export function DrawBar({
  cards,
  turn,
  passTo,
  drawsLeft = 1,
  onDraw,
  suggest,
}: {
  cards: Card[];
  turn: DrawTurn;
  /** Pass the Trash: who gets the cards. */
  passTo?: string;
  /** Draw games: draws still to come, this one included. */
  drawsLeft?: number;
  onDraw: (discard: number[]) => void;
  suggest?: number[] | null;
}) {
  const { mode, maxDiscard, minDiscard } = turn;
  const [picked, setPicked] = useState<number[]>([]);
  const toggle = (k: number) =>
    setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : p.length < maxDiscard ? [...p, k] : maxDiscard === 1 ? [k] : p));
  // On big screens the coach also shows in the table's lower-right corner (the copy here is hidden there by CSS).
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => setSlot(document.getElementById('draw-coach-slot')), [suggest]);
  const names = (ks: number[]) => ks.map((k) => `the ${rankName(cards[k].rank)}`).join(', ');
  const n = minDiscard;
  const word = n === 1 ? 'card' : 'cards';
  const hint =
    mode === 'pass'
      ? `Pick ${n} ${word} to pass to ${passTo ?? 'the player on your left'}. Everyone picks at the same time, so you see what you get afterwards.`
      : mode === 'discard'
        ? `Pick ${n === 1 ? 'the card' : `${n} cards`} to throw away. You don't get new ones.`
        : `Tap the cards you want to throw away. You get new ones in their place.${drawsLeft > 1 ? ` (${drawsLeft} draws left, counting this one.)` : ''}`;
  const coachText = (s: number[]) =>
    mode === 'pass'
      ? `Pass ${names(s)}.`
      : mode === 'discard'
        ? `Throw away ${names(s)}.`
        : s.length === 0
          ? 'Stand pat: your hand is already made.'
          : `Throw away ${names(s)} and keep the rest.`;
  const coach = (cls: string) =>
    suggest ? (
      <div className={`coach coach-draw ${cls}`}>
        <span className="coach-label">🎓 Coach</span>
        <span className="coach-reason">{coachText(suggest)}</span>
        {suggest.length > 0 && (
          <button className="chip-btn" onClick={() => setPicked(suggest.slice(0, maxDiscard))}>
            Pick {suggest.length === 1 ? 'this' : 'these'}
          </button>
        )}
      </div>
    ) : null;
  const ready = picked.length >= minDiscard;
  const go =
    mode === 'pass'
      ? ready ? `Pass ${picked.length}` : `Pick ${minDiscard - picked.length} more`
      : mode === 'discard'
        ? ready ? 'Throw away' : `Pick ${minDiscard === 1 ? 'a card' : `${minDiscard} cards`}`
        : picked.length ? `Draw ${picked.length}` : 'Pick cards to draw';
  return (
    <div className="action-bar draw-bar">
      <div className="draw-hint">{hint}</div>
      {slot && suggest && createPortal(coach(''), slot)}
      {coach('coach-draw-inline')}
      <div className="draw-cards">
        {cards.map((c, k) => (
          <CardView key={`${c.rank}${c.suit}`} card={c} size={cards.length > 5 ? 'md' : 'lg'} selected={picked.includes(k)} onClick={() => toggle(k)} />
        ))}
      </div>
      <div className="action-buttons">
        {mode === 'draw' && (
          <button className={`btn btn-call ${suggest && suggest.length === 0 ? 'coach-pick' : ''}`} onClick={() => onDraw([])}>
            Stand pat
          </button>
        )}
        <button className="btn btn-raise" disabled={mode === 'draw' ? !picked.length : !ready} onClick={() => onDraw(picked)}>
          {go}
        </button>
      </div>
    </div>
  );
}
