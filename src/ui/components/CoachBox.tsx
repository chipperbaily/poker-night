import type { CoachAdvice } from '../../bots';
import { money } from '../describe';

const pct = (x: number) => (x >= 0.995 ? '>99%' : x < 0.005 ? '<1%' : `${Math.round(x * 100)}%`);

function moveLabel(a: CoachAdvice): string {
  switch (a.move) {
    case 'fold': return 'Fold';
    case 'check': return 'Check';
    case 'call': return `Call ${money(a.callAmount)}`;
    case 'bet': return a.raiseTo ? `Bet ${money(a.raiseTo)}` : 'Bet';
    case 'raise': return a.raiseTo ? `Raise to ${money(a.raiseTo)}` : 'Raise';
  }
}

/** Coach mode: win chance, the price of calling, and a suggested play with its reason. */
export function CoachBox({ advice }: { advice: CoachAdvice | null }) {
  if (!advice) {
    return (
      <div className="coach">
        <span className="coach-label">🎓 Coach</span>
        <span className="coach-reason muted">Thinking it over…</span>
      </div>
    );
  }
  return (
    <div className="coach">
      <span className="coach-label">🎓 Coach</span>
      <span className="coach-stat" title="Estimated chance your hand ends up best, against the hands your opponents are likely to hold">
        <b>{pct(advice.equity)}</b> to win
      </span>
      {advice.callAmount > 0 && (
        <span className="coach-stat" title="Pot odds: the share of the pot your call would be. Win more often than this and calling pays.">
          need <b>{pct(advice.potOdds)}</b>
        </span>
      )}
      <span className={`coach-move move-${advice.move}`}>
        {moveLabel(advice)}
        {advice.close && <small> (close)</small>}
      </span>
      <span className="coach-reason">{advice.reason}</span>
    </div>
  );
}
