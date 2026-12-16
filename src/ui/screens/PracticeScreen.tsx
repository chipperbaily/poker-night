import { useEscape } from '../components/useEscape';
import { useMemo, useState } from 'react';
import { getLegalActions } from '../../engine';
import { answerSpot, buildSpot, dailySpot, HUMAN_SEAT, Spot, SpotResult, SPOTS, todayKey } from '../../session';
import type { Verdict } from '../../bots';
import { Table } from '../components/Table';
import { ActionBar } from '../components/ActionBar';
import { money, youify } from '../describe';

const PRACTICE_KEY = 'holdem.practice';
const DAILY_KEY = 'holdem.daily';
const ICON: Record<Verdict, string> = { good: '✓', ok: '≈', mistake: '✗' };
const LABEL: Record<Verdict, string> = { good: 'Good play!', ok: 'Not bad', mistake: 'Not the best play' };

function load(key: string): Record<string, Verdict> {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '{}');
  } catch {
    return {};
  }
}

/** Days in a row (ending today or yesterday) with a daily challenge done. */
function dailyStreak(done: Record<string, Verdict>): number {
  const d = new Date();
  if (!done[todayKey(d)]) d.setDate(d.getDate() - 1);
  let n = 0;
  while (done[todayKey(d)]) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
function moveText(move: string, amount?: number) {
  if (move === 'call') return amount ? `Call ${money(amount)}` : 'Call';
  if ((move === 'bet' || move === 'raise') && amount) return `${move === 'bet' ? 'Bet' : 'Raise to'} ${money(amount)}`;
  return move[0].toUpperCase() + move.slice(1);
}

export function PracticeScreen({ onBack }: { onBack: () => void }) {
  useEscape(onBack);
  const [spot, setSpotState] = useState<Spot | null>(null);
  // Bumped on every (re)start so 'Try again' deals a fresh view.
  const [attempt, setAttempt] = useState(0);
  const setSpot = (s: Spot | null) => {
    setSpotState(s);
    setAttempt((n) => n + 1);
  };
  const [practice, setPractice] = useState(() => load(PRACTICE_KEY));
  const [daily, setDaily] = useState(() => load(DAILY_KEY));
  const today = dailySpot();
  const todayDone = daily[todayKey()];

  const record = (sp: Spot, v: Verdict) => {
    if (sp.id.startsWith('daily-')) {
      // Only your first answer of the day counts.
      if (daily[todayKey()]) return;
      const next = { ...daily, [todayKey()]: v };
      localStorage.setItem(DAILY_KEY, JSON.stringify(next));
      setDaily(next);
    } else {
      // Keep your best result for each spot.
      const order: Verdict[] = ['mistake', 'ok', 'good'];
      if (practice[sp.id] && order.indexOf(practice[sp.id]) >= order.indexOf(v)) return;
      const next = { ...practice, [sp.id]: v };
      localStorage.setItem(PRACTICE_KEY, JSON.stringify(next));
      setPractice(next);
    }
  };

  if (spot) {
    const idx = SPOTS.findIndex((s) => s.id === spot.id);
    const nextSpot = idx >= 0 ? SPOTS[(idx + 1) % SPOTS.length] : null;
    return (
      <SpotView
        key={`${spot.id}-${attempt}`}
        spot={spot}
        onDone={(v) => record(spot, v)}
        onBack={() => setSpot(null)}
        onNext={nextSpot ? () => setSpot(nextSpot) : undefined}
        onRetry={() => setSpot(spot)}
      />
    );
  }

  const solved = Object.values(practice).filter((v) => v === 'good').length;
  const streak = dailyStreak(daily);
  return (
    <div className="stats-screen">
      <div className="stats-head">
        <button className="btn btn-small" onClick={onBack}>← Back</button>
        <h2>Practice</h2>
      </div>
      <button className={`daily-card ${todayDone ? 'done' : ''}`} onClick={() => setSpot(today)}>
        <span className="daily-icon">📅</span>
        <div>
          <strong>Daily challenge</strong>
          <div className="small muted">
            {todayDone ? `Done today (${ICON[todayDone]} ${LABEL[todayDone]}). Come back tomorrow for a new one.` : 'A new spot every day. Your first answer counts.'}
          </div>
        </div>
        <span className="daily-streak" title="Days in a row">🔥 {streak}</span>
      </button>
      <div className="stats-card">
        <h3>Practice spots <span className="muted">{solved} of {SPOTS.length} nailed</span></h3>
        <p className="muted small">Each spot deals you into one key decision. The coach grades your choice, then you see how the hand plays out.</p>
        <div className="spot-grid">
          {SPOTS.map((s) => (
            <button key={s.id} className="spot-tile" onClick={() => setSpot(s)}>
              <span className={`spot-mark ${practice[s.id] ? `v-${practice[s.id]}` : ''}`}>{practice[s.id] ? ICON[practice[s.id]] : '○'}</span>
              <div>
                <strong>{s.title}</strong>
                <div className="small muted">{s.lesson}</div>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function SpotView({ spot, onDone, onBack, onNext, onRetry }: { spot: Spot; onDone: (v: Verdict) => void; onBack: () => void; onNext?: () => void; onRetry: () => void }) {
  useEscape(onBack);
  const start = useMemo(() => buildSpot(spot), [spot]);
  const [result, setResult] = useState<SpotResult | null>(null);
  const legal = getLegalActions(start.game);
  const me = start.game.seats[HUMAN_SEAT];
  const session = result ? { ...start, game: result.finished } : start;
  const finalHand = result?.finished.hand;
  return (
    <div className="game practice">
      <header className="topbar">
        <button className="btn btn-small" onClick={onBack}>← Spots</button>
        <div className="topbar-info practice-title">
          <strong>{spot.title}</strong> · {spot.lesson}
        </div>
        <div />
      </header>
      <main className="game-main practice-main">
        <div className="table-area">
          <Table session={session} thinking={null} revealAll={!!result} />
          <div className="controls">
            {!result && legal ? (
              <ActionBar
                legal={legal}
                stack={me.stack}
                betThisStreet={me.betThisStreet}
                bigBlind={start.game.config.bigBlind}
                onAct={(a) => {
                  const r = answerSpot(start, a);
                  setResult(r);
                  onDone(r.verdict);
                }}
              />
            ) : result ? (
              <div className={`result-panel replay-tip v-${result.verdict}-box`}>
                <div className="result-big">{ICON[result.verdict]} {LABEL[result.verdict]}</div>
                <div>
                  You: <b>{moveText(result.move)}</b> · Coach: <b>{moveText(result.advice.move, result.advice.move === 'call' ? result.advice.callAmount : result.advice.raiseTo)}</b>
                  <span className="muted"> · {pct(result.advice.equity)} to win{result.advice.callAmount > 0 ? `, needed ${pct(result.advice.potOdds)}` : ''}</span>
                </div>
                <div>{result.tip}</div>
                {finalHand?.result && <div className="muted small">How it played out: {finalHand.result.summary.map(youify).join(' ')}</div>}
                {result.verdict !== 'mistake' && (finalHand?.result?.netChange[HUMAN_SEAT] ?? 0) < 0 && (
                  <div className="small">Unlucky this time, but good decisions win over many hands. Poker rewards the choice, not one result.</div>
                )}
                {result.verdict === 'mistake' && (finalHand?.result?.netChange[HUMAN_SEAT] ?? 0) > 0 && (
                  <div className="small">It worked out this time, but over many hands this choice loses chips.</div>
                )}
                <div className="result-actions">
                  <button className="btn btn-small" onClick={onRetry}>↺ Try again</button>
                  <button className="btn btn-small" onClick={onBack}>All spots</button>
                  {onNext && <button className="btn btn-raise" onClick={onNext}>Next spot ▶</button>}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </main>
    </div>
  );
}
