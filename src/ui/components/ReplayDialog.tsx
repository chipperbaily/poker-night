import { useEffect, useMemo, useState } from 'react';
import { Card, Seat } from '../../engine';
import type { DecisionReview, Verdict } from '../../bots';
import { HandRecord, HUMAN_SEAT } from '../../session';
import { describeEvent, money, youify } from '../describe';
import { CardView } from './CardView';
import { useEscape } from './useEscape';

const pct = (x: number) => `${Math.round(x * 100)}%`;
const VERDICT: Record<Verdict, { icon: string; label: string }> = {
  good: { icon: '✓', label: 'Good play' },
  ok: { icon: '≈', label: 'Fine' },
  mistake: { icon: '✗', label: 'Worth a look' },
};

function moveText(move: string, amount?: number): string {
  if (move === 'call') return amount ? `Call ${money(amount)}` : 'Call';
  if ((move === 'bet' || move === 'raise') && amount) return `${move === 'bet' ? 'Bet' : 'Raise to'} ${money(amount)}`;
  return move[0].toUpperCase() + move.slice(1);
}

/**
 * Step through a finished hand, action by action. At each of your decisions
 * the coach says what it would have done and why.
 */
export function ReplayDialog({ record, seats, onClose }: { record: HandRecord; seats: Seat[]; onClose: () => void }) {
  // Only events that read as a line of the story.
  const steps = useMemo(
    () => record.events.map((e, i) => ({ e, i, text: describeEvent(e, seats) })).filter((s) => s.text),
    [record, seats],
  );
  const decisions = record.decisions ?? [];
  const byEvent = useMemo(() => new Map<number, DecisionReview>(decisions.map((d) => [d.eventIndex, d])), [decisions]);
  const decisionSteps = steps.map((s, k) => (byEvent.has(s.i) ? k : -1)).filter((k) => k >= 0);
  const [k, setK] = useState(() => (decisionSteps.length ? decisionSteps[0] : 0));
  const last = steps.length - 1;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') setK((x) => Math.min(last, x + 1));
      if (e.key === 'ArrowLeft') setK((x) => Math.max(0, x - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [last]);

  // Keep the current line visible in the list.
  useEffect(() => {
    document.querySelector('.replay-line.on')?.scrollIntoView({ block: 'nearest' });
  }, [k]);

  // Table as it stood after step k.
  const upTo = steps[k]?.i ?? 0;
  let board: Card[] = [];
  let pot = 0;
  let shown = false;
  for (let i = 0; i <= upTo; i++) {
    const e = record.events[i];
    if (e.kind === 'street') board = e.board;
    if (e.kind === 'blind' || e.kind === 'action') pot += e.amount;
    if (e.kind === 'uncalled') pot -= e.amount;
    if (e.kind === 'showdown') shown = true;
  }
  const me = record.players.find((p) => p.seat === HUMAN_SEAT);
  const others = shown ? record.players.filter((p) => p.seat !== HUMAN_SEAT && p.holeCards.length) : [];
  const review = steps[k] ? byEvent.get(steps[k].i) : undefined;
  const actionEvent = review ? record.events[review.eventIndex] : undefined;
  const youAmount = actionEvent?.kind === 'action' ? (actionEvent.action === 'call' ? actionEvent.amount : actionEvent.toTotal) : undefined;
  const counts = { good: 0, ok: 0, mistake: 0 };
  for (const d of decisions) counts[d.verdict]++;
  const nextDecision = decisionSteps.find((x) => x > k);

  useEscape(onClose);
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal modal-wide replay" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Replay: hand #{record.number}</h3>
          <button className="btn btn-small" onClick={onClose}>✕</button>
        </div>
        <div className="replay-score">
          {decisions.length ? (
            <>
              <span>Your decisions:</span>
              {counts.good > 0 && <span className="v-good">✓ {counts.good} good</span>}
              {counts.ok > 0 && <span className="v-ok">≈ {counts.ok} fine</span>}
              {counts.mistake > 0 && <span className="v-mistake">✗ {counts.mistake} worth a look</span>}
            </>
          ) : (
            <span className="muted">No coach notes for this hand (you didn't act, or it was played before reviews existed).</span>
          )}
        </div>

        <div className="replay-table">
          <div className="replay-row">
            <span className="replay-label">You</span>
            {me?.holeCards.map((c, i) => <CardView key={i} card={c} size="sm" />)}
          </div>
          <div className="replay-row">
            <span className="replay-label">Board</span>
            {board.length ? board.map((c, i) => <CardView key={i} card={c} size="sm" />) : <span className="muted">none yet</span>}
          </div>
          <div className="replay-row">
            <span className="replay-label">Pot</span>
            <strong>{money(pot)}</strong>
          </div>
          {others.map((p) => (
            <div key={p.seat} className="replay-row">
              <span className="replay-label">{p.name}</span>
              {p.holeCards.map((c, i) => <CardView key={i} card={c} size="sm" />)}
            </div>
          ))}
        </div>

        <div className="replay-now">{youify(steps[k]?.text ?? '')}</div>
        {review && (
          <div className={`replay-tip v-${review.verdict}-box`}>
            <div className="replay-tip-head">
              <strong>{VERDICT[review.verdict].icon} {VERDICT[review.verdict].label}</strong>
              <span>
                You: <b>{moveText(review.move, youAmount)}</b> · Coach: <b>{moveText(review.advice.move, review.advice.move === 'call' ? review.advice.callAmount : review.advice.raiseTo)}</b>
              </span>
              <span className="muted">
                {pct(review.advice.equity)} to win{review.advice.callAmount > 0 ? ` · needed ${pct(review.advice.potOdds)}` : ''}
              </span>
            </div>
            <div>{review.tip}</div>
          </div>
        )}

        <div className="replay-controls">
          <button className="btn btn-small" onClick={() => setK(0)} disabled={k === 0}>⏮</button>
          <button className="btn btn-small" onClick={() => setK(Math.max(0, k - 1))} disabled={k === 0}>◀ Back</button>
          <span className="muted">{k + 1} / {steps.length}</span>
          <button className="btn btn-small" onClick={() => setK(Math.min(last, k + 1))} disabled={k === last}>Next ▶</button>
          <button className="btn btn-small" onClick={() => setK(last)} disabled={k === last}>⏭</button>
          {nextDecision !== undefined && (
            <button className="btn btn-small btn-on" onClick={() => setK(nextDecision)}>Next decision ⤵</button>
          )}
        </div>

        <div className="replay-list">
          {steps.map((s, j) => {
            const d = byEvent.get(s.i);
            return (
              <button key={s.i} className={`replay-line ${j === k ? 'on' : ''} ${j > k ? 'future' : ''}`} onClick={() => setK(j)}>
                {d && <span className={`v-${d.verdict}`}>{VERDICT[d.verdict].icon} </span>}
                {youify(s.text!)}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
