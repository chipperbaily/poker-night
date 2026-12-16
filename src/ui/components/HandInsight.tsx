import { Card } from '../../engine';
import { readHand } from '../../lingo';

/** A running commentary on your own hand: what you have and what you're drawing to. */
export function HandInsight({ hole, board }: { hole: Card[]; board: Card[] }) {
  if (hole.length < 2) return null;
  const r = readHand(hole, board);
  return (
    <div className={`insight insight-${r.tier}`}>
      <span className="insight-label">Your hand</span>
      <strong className="insight-made">{r.made}</strong>
      {r.draws.map((d, i) => (
        <span key={i} className="insight-draw">{d}</span>
      ))}
      {r.hitChance !== null && (
        <span className="insight-odds">
          ~{Math.round(r.hitChance * 100)}% to hit {board.length === 3 ? 'by the river' : 'on the river'}
        </span>
      )}
    </div>
  );
}
