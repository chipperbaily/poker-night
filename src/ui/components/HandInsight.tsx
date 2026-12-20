import { useContext, useMemo } from 'react';
import { WildContext } from './CardView';
import { Card } from '../../engine';
import { readHand } from '../../lingo';

/**
 * A running commentary on your own hand: what you have and what you're drawing to.
 * Always takes the same space (even between hands) so the table doesn't jump around.
 */
export function HandInsight({ hole, board, variantId, idle, drawPhase, drawsLeft = 1, opponents }: { hole: Card[]; board: Card[]; variantId: string; idle?: string; drawPhase?: boolean; drawsLeft?: number; opponents?: number }) {
  const key = hole.map((c) => c.rank + c.suit).join() + '|' + board.map((c) => c.rank + c.suit).join();
  const wild = useContext(WildContext);
  const r = useMemo(() => (idle || hole.length < 2 ? null : readHand(hole, board, variantId, drawPhase, wild, drawsLeft, opponents)), [key, variantId, idle, drawPhase, wild, drawsLeft, opponents]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!r) {
    return (
      <div className="insight insight-idle">
        <span className="insight-label">Your hand</span>
        <span>{idle ?? 'Waiting for the deal'}</span>
      </div>
    );
  }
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
