import { useEffect, useState } from 'react';
import { LegalActions, PlayerAction } from '../../engine';
import { money } from '../describe';

interface Props {
  legal: LegalActions;
  stack: number;
  betThisStreet: number;
  bigBlind: number;
  onAct: (a: PlayerAction) => void;
}

export function ActionBar({ legal, stack, betThisStreet, bigBlind, onAct }: Props) {
  const min = legal.minRaiseTo ?? 0;
  const max = legal.maxRaiseTo ?? 0;
  const [raiseTo, setRaiseTo] = useState(min);
  useEffect(() => setRaiseTo(min), [min, legal.seat, legal.currentBet]);

  const potAfterCall = legal.potTotal + legal.callAmount;
  const clamp = (x: number) => Math.max(min, Math.min(max, Math.round(x)));
  const presets = [
    { label: 'Min', to: min },
    { label: '½ Pot', to: clamp(legal.currentBet + potAfterCall / 2) },
    { label: 'Pot', to: clamp(legal.currentBet + potAfterCall) },
    { label: 'All-in', to: max },
  ].filter((p, i, arr) => arr.findIndex((q) => q.to === p.to) === i);

  const allIn = raiseTo >= betThisStreet + stack;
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
            <span className="odds"> · you need to win {Math.round((legal.callAmount / (potAfterCall)) * 100)}% to break even</span>
          </>
        ) : (
          <>No bet to you · pot {money(legal.potTotal)}</>
        )}
      </div>
      <div className="action-buttons">
        <button className="btn btn-fold" onClick={() => onAct({ type: 'fold' })} title="F">
          Fold
        </button>
        {legal.canCheck ? (
          <button className="btn btn-call" onClick={() => onAct({ type: 'check' })} title="C">
            Check
          </button>
        ) : (
          <button className="btn btn-call" onClick={() => onAct({ type: 'call' })} title="C">
            {callIsAllIn ? `Call all-in ${money(legal.callAmount)}` : `Call ${money(legal.callAmount)}`}
          </button>
        )}
        {legal.canRaise && (
          <button className="btn btn-raise" onClick={() => onAct({ type: 'raise', to: clamp(raiseTo) })} title="R">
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
