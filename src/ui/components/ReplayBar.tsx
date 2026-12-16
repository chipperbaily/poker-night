import { useEffect } from 'react';
import { Seat } from '../../engine';
import type { DecisionReview } from '../../bots';
import { HandRecord, ReplayStep } from '../../session';
import { describeEvent, money, youify } from '../describe';

const pct = (x: number) => (x >= 0.995 ? '>99%' : x < 0.005 ? '<1%' : `${Math.round(x * 100)}%`);
const LABEL = { good: '✓ Good play', ok: '≈ Fine', mistake: '✗ Worth a look' } as const;

function moveText(move: string, amount?: number): string {
  if (move === 'call') return amount ? `Call ${money(amount)}` : 'Call';
  if ((move === 'bet' || move === 'raise') && amount) return `${move === 'bet' ? 'Bet' : 'Raise to'} ${money(amount)}`;
  return move[0].toUpperCase() + move.slice(1);
}

/**
 * Controls for replaying a hand on the table. Everything sits in fixed-size
 * slots, so the buttons never move while you step through.
 */
export function ReplayBar({ record, steps, k, setK, seats, onExit }: { record: HandRecord; steps: ReplayStep[]; k: number; setK: (k: number) => void; seats: Seat[]; onExit: () => void }) {
  const last = steps.length - 1;
  const byEvent = new Map<number, DecisionReview>((record.decisions ?? []).map((d) => [d.eventIndex, d]));
  const decisionSteps = steps.map((s, j) => (byEvent.has(s.eventIndex) ? j : -1)).filter((j) => j >= 0);
  const nextDecision = decisionSteps.find((j) => j > k);
  const step = steps[k];
  const e = record.events[step.eventIndex];
  const text = e ? describeEvent(e, seats) : null;
  const review = byEvent.get(step.eventIndex);
  const youAmount = e?.kind === 'action' ? (e.action === 'call' ? e.amount : e.toTotal) : undefined;

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'ArrowRight') setK(Math.min(last, k + 1));
      if (ev.key === 'ArrowLeft') setK(Math.max(0, k - 1));
      if (ev.key === 'Escape') onExit();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [k, last, setK, onExit]);

  return (
    <div className="action-bar replay-bar">
      <div className="replay-bar-text">{text ? youify(text) : `Hand #${record.number} is dealt`}</div>
      <div className={`replay-bar-tip ${review ? `v-${review.verdict}-box` : ''}`}>
        {review ? (
          <>
            <div>
              <strong>{LABEL[review.verdict]}</strong> · You: <b>{moveText(review.move, youAmount)}</b> · Coach:{' '}
              <b>{moveText(review.advice.move, review.advice.move === 'call' ? review.advice.callAmount : review.advice.raiseTo)}</b>
              <span className="muted"> · {pct(review.advice.equity)} to win{review.advice.callAmount > 0 ? `, needed ${pct(review.advice.potOdds)}` : ''}</span>
            </div>
            <div className="replay-bar-tiptext">{review.tip}</div>
          </>
        ) : (
          <span className="muted">
            {decisionSteps.length ? 'Step through, or jump to your next decision for the coach’s notes.' : 'No coach notes for this hand.'}
          </span>
        )}
      </div>
      <div className="replay-bar-buttons">
        <button className="btn btn-small" onClick={() => setK(0)} disabled={k === 0} title="Start">⏮</button>
        <button className="btn btn-small" onClick={() => setK(Math.max(0, k - 1))} disabled={k === 0}>◀ Back</button>
        <span className="replay-count">{k + 1} / {steps.length}</span>
        <button className="btn btn-small" onClick={() => setK(Math.min(last, k + 1))} disabled={k === last}>Next ▶</button>
        <button className="btn btn-small" onClick={() => setK(last)} disabled={k === last} title="End">⏭</button>
        <button className="btn btn-small btn-on" onClick={() => nextDecision !== undefined && setK(nextDecision)} disabled={nextDecision === undefined}>
          Your next decision
        </button>
        <button className="btn btn-small" onClick={onExit}>✕ Done</button>
      </div>
    </div>
  );
}
