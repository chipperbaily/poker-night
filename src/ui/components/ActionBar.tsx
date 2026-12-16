import { useEffect, useState } from 'react';
import { LegalActions, PlayerAction } from '../../engine';
import { money } from '../describe';
import type { CoachAdvice } from '../../bots';

interface Props {
  legal: LegalActions;
  stack: number;
  betThisStreet: number;
  bigBlind: number;
  onAct: (a: PlayerAction) => void;
  /** Coach mode: advice for this decision (null while it's being worked out). */
  coach?: CoachAdvice | null;
  coachOn?: boolean;
  /** Fold and Check/Call are shown beside your seat on the table instead. */
  seatButtons?: boolean;
}

export function ActionBar({ legal, stack, betThisStreet, bigBlind, onAct, coach, coachOn, seatButtons }: Props) {
  const min = legal.minRaiseTo ?? 0;
  const max = legal.maxRaiseTo ?? 0;
  const [raiseTo, setRaiseTo] = useState(min);
  const coachTo = coach && (coach.move === 'bet' || coach.move === 'raise') ? coach.raiseTo : undefined;
  useEffect(() => setRaiseTo(min), [min, legal.seat, legal.currentBet]);
  // Start the slider at the coach's size once the advice arrives.
  useEffect(() => {
    if (coachTo) setRaiseTo(Math.max(min, Math.min(max, Math.round(coachTo))));
  }, [coachTo]); // eslint-disable-line react-hooks/exhaustive-deps

  const potAfterCall = legal.potTotal + legal.callAmount;
  const clamp = (x: number) => Math.max(min, Math.min(max, Math.round(x)));
  const presets = [
    ...(coachTo ? [{ label: '🎓 Coach', to: clamp(coachTo) }] : []),
    { label: 'Min', to: min },
    { label: '½ Pot', to: clamp(legal.currentBet + potAfterCall / 2) },
    { label: 'Pot', to: clamp(legal.currentBet + potAfterCall) },
    { label: 'All-in', to: max },
  ].filter((p, i, arr) => arr.findIndex((q) => q.to === p.to) === i);

  const allIn = raiseTo >= betThisStreet + stack;
  const pick = !coachOn || !coach ? null : coach.move === 'bet' ? 'raise' : coach.move;
  const raiseWord = legal.isOpeningBet ? 'Bet' : 'Raise to';
  const callIsAllIn = legal.callAmount >= stack;

  // Keyboard shortcuts: F fold, C check/call, R bet/raise.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      const k = e.key.toLowerCase();
      if (k === 'f' && legal.canCall) onAct({ type: 'fold' });
      if (k === 'c') onAct(legal.canCheck ? { type: 'check' } : { type: 'call' });
      if (k === 'r' && legal.canRaise) onAct({ type: 'raise', to: clamp(raiseTo) });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [legal, raiseTo, onAct]);

  return (
    <div className="action-bar">
      <div className="action-info">
        {legal.canCall ? (
          <>
            <strong>{money(legal.callAmount)}</strong> to call · pot {money(legal.potTotal)}
            {!coachOn && <span className="odds"> · you need to win {Math.round((legal.callAmount / (potAfterCall)) * 100)}% to break even</span>}
          </>
        ) : (
          <>No bet to you · pot {money(legal.potTotal)}</>
        )}
      </div>
      <div className={`action-buttons ${seatButtons ? 'action-buttons-raise' : ''}`}>
        {!seatButtons && (
          <>
        <button className={`btn btn-fold ${pick === 'fold' ? 'coach-pick' : ''}`} onClick={() => onAct({ type: 'fold' })} title="F">
          Fold
        </button>
        {legal.canCheck ? (
          <button className={`btn btn-call ${pick === 'check' ? 'coach-pick' : ''}`} onClick={() => onAct({ type: 'check' })} title="C">
            Check
          </button>
        ) : (
          <button className={`btn btn-call ${pick === 'call' ? 'coach-pick' : ''}`} onClick={() => onAct({ type: 'call' })} title="C">
            {callIsAllIn ? `Call all-in ${money(legal.callAmount)}` : `Call ${money(legal.callAmount)}`}
          </button>
        )}
          </>
        )}
        {legal.canRaise && (
          <button className={`btn btn-raise ${pick === 'raise' ? 'coach-pick' : ''}`} onClick={() => onAct({ type: 'raise', to: clamp(raiseTo) })} title="R">
            {allIn ? `All-in ${money(raiseTo)}` : `${raiseWord} ${money(raiseTo)}`}
          </button>
        )}
      </div>
      {legal.canRaise && min !== max && (
        <div className="raise-controls">
          {presets.map((p) => (
            <button key={p.label} className={`chip-btn ${raiseTo === p.to ? 'on' : ''}`} onClick={() => setRaiseTo(p.to)}>
              {p.label}
            </button>
          ))}
          <input
            type="range"
            min={min}
            max={max}
            step={Math.max(1, Math.floor(bigBlind / 2))}
            value={raiseTo}
            onChange={(e) => setRaiseTo(clamp(Number(e.target.value)))}
            aria-label="Raise amount"
          />
          <input
            type="number"
            className="raise-input"
            min={min}
            max={max}
            value={raiseTo}
            onChange={(e) => setRaiseTo(Number(e.target.value))}
            onBlur={() => setRaiseTo(clamp(raiseTo))}
            aria-label="Raise to"
          />
        </div>
      )}
    </div>
  );
}

/** Fold (left of your seat) and Check/Call (right of it), placed on the table. */
export function seatActionButtons({ legal, stack, onAct, coach, coachOn }: Pick<Props, 'legal' | 'stack' | 'onAct' | 'coach' | 'coachOn'>): { left: React.ReactNode; right: React.ReactNode } {
  const pick = !coachOn || !coach ? null : coach.move === 'bet' ? 'raise' : coach.move;
  const callIsAllIn = legal.callAmount >= stack;
  return {
    left: (
      <button className={`btn btn-fold seat-btn ${pick === 'fold' ? 'coach-pick' : ''}`} onClick={() => onAct({ type: 'fold' })} title="F">
        Fold
      </button>
    ),
    right: legal.canCheck ? (
      <button className={`btn btn-call seat-btn ${pick === 'check' ? 'coach-pick' : ''}`} onClick={() => onAct({ type: 'check' })} title="C">
        Check
      </button>
    ) : (
      <button className={`btn btn-call seat-btn ${pick === 'call' ? 'coach-pick' : ''}`} onClick={() => onAct({ type: 'call' })} title="C">
        {callIsAllIn ? <>Call all-in<br />{money(legal.callAmount)}</> : <>Call<br />{money(legal.callAmount)}</>}
      </button>
    ),
  };
}
