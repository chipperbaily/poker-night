import { useEscape } from '../components/useEscape';
import { useState } from 'react';
import { CATEGORY_NAMES, HandCategory, listVariants } from '../../engine';
import { ACHIEVEMENTS, bestSession, PlayerProfile, ratingTitle, rivalryLabel } from '../../session';
import { CAST, getCue, getPersonality } from '../../bots';
import { money } from '../describe';
import { ChatService } from '../../chat/chat';
import { CoachNotebook } from '../components/CoachNotebook';

const TITLE_STEPS = [900, 1000, 1100, 1250, 1400, 1600];
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

function RatingChart({ history, rating }: { history: number[]; rating: number }) {
  const pts = history.length > 1 ? history : [rating, rating];
  const lo = Math.min(...pts) - 10;
  const hi = Math.max(...pts) + 10;
  const W = 600;
  const H = 140;
  const x = (i: number) => (i / (pts.length - 1)) * W;
  const y = (v: number) => H - ((v - lo) / (hi - lo)) * H;
  const line = pts.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  return (
    <svg className="rating-chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-label="Rating over time">
      {TITLE_STEPS.filter((t) => t > lo && t < hi).map((t) => (
        <g key={t}>
          <line x1={0} x2={W} y1={y(t)} y2={y(t)} className="chart-grid" vectorEffect="non-scaling-stroke" />
          <text x={4} y={y(t) < 14 ? y(t) + 12 : y(t) - 3} className="chart-label">{ratingTitle(t)} {t}</text>
        </g>
      ))}
      <polyline points={`0,${H} ${line} ${W},${H}`} className="chart-area" />
      <polyline points={line} className="chart-line" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function Bar({ value, max, className = '' }: { value: number; max: number; className?: string }) {
  return (
    <div className="stat-bar">
      <div className={`stat-bar-fill ${className}`} style={{ width: `${max ? Math.min(100, (value / max) * 100) : 0}%` }} />
    </div>
  );
}

/** Reads your style from the same public stats the bots learn from. */
function StyleCard({ p }: { p: PlayerProfile }) {
  const s = p.style;
  if (!s || s.hands < 10) return <p className="muted">Play a few more hands and your style will show up here.</p>;
  const loose = s.vpip / s.hands;
  const aggr = s.bets / Math.max(1, s.bets + s.calls);
  const folds = s.facedBet ? s.foldedToBet / s.facedBet : 0;
  const kind = `${loose > 0.35 ? 'Loose' : 'Tight'}-${aggr > 0.45 ? 'aggressive' : 'passive'}`;
  const note: Record<string, string> = {
    'Tight-aggressive': 'The classic winning style: few hands, played hard.',
    'Loose-aggressive': 'You put lots of pressure on the table. Great when it works, costly when it doesn\'t.',
    'Tight-passive': 'Careful, but you let opponents set the pace. Try betting your good hands more.',
    'Loose-passive': 'You call a lot. The bots notice this and value-bet you thinner. Fold more, raise more.',
  };
  return (
    <>
      <div className="style-kind"><strong>{kind}</strong> <span className="muted">{note[kind]}</span></div>
      <div className="style-rows">
        <span>Hands you play</span><Bar value={loose} max={1} /><b>{Math.round(loose * 100)}%</b>
        <span>Raise before the flop</span><Bar value={s.pfr / s.hands} max={1} /><b>{pct(s.pfr, s.hands)}%</b>
        <span>Bet or raise (vs. call)</span><Bar value={aggr} max={1} /><b>{Math.round(aggr * 100)}%</b>
        <span>Fold when bet into</span><Bar value={folds} max={1} /><b>{Math.round(folds * 100)}%</b>
      </div>
    </>
  );
}

export function StatsScreen({ profile: p, onBack, chat, onReset }: { profile: PlayerProfile; onBack: () => void; chat?: ChatService; onReset?: () => void }) {
  const [confirmReset, setConfirmReset] = useState(false);
  useEscape(onBack);
  useEscape(() => setConfirmReset(false), confirmReset);
  const next = TITLE_STEPS.find((t) => t > p.rating);
  const grades = p.coachGrades;
  const graded = grades.good + grades.ok + grades.mistake;
  const handMax = Math.max(1, ...Object.values(p.winningHands));
  const earned = ACHIEVEMENTS.filter((a) => p.achievements[a.id]).length;
  return (
    <div className="stats-screen">
      <div className="stats-head">
        <button className="btn btn-small" onClick={onBack}>← Back</button>
        <h2>Your stats</h2>
      </div>
      {confirmReset && onReset && (
        <div className="modal-bg" onClick={() => setConfirmReset(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Start your record over?</h3>
            <p>This erases your casual rating (back to 1,000), lifetime stats, achievements, rivalries, coach notebook and practice scores. <strong>It can't be undone.</strong></p>
            <p className="muted">Saved games and your settings are kept.</p>
            <div className="reset-btns">
              <button className="btn btn-fold" onClick={() => { onReset(); setConfirmReset(false); }}>Yes, reset everything</button>
              <button className="btn btn-call" onClick={() => setConfirmReset(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      <section className="stats-card">
        <div className="stats-rating">
          <div className="muted small">Casual rating</div>
          <div className="big">⭐ {Math.round(p.rating).toLocaleString()} <span className="title">{ratingTitle(p.rating)}</span></div>
          <div className="muted">
            Peak {Math.round(p.peakRating).toLocaleString()}
            {next && ` · ${Math.ceil(next - p.rating)} points to ${ratingTitle(next)}`}
          </div>
        </div>
        <RatingChart history={p.ratingHistory} rating={p.rating} />
      </section>

      <section className="stats-card">
        <h3>Overview</h3>
        <div className="profile-stats">
          <div><span>{p.handsPlayed.toLocaleString()}</span>hands</div>
          <div><span>{pct(p.handsWon, p.handsPlayed)}%</span>hands won</div>
          <div><span>{pct(p.showdownsWon, p.showdowns)}%</span>showdowns won</div>
          <div><span className={p.netChips >= 0 ? 'pos' : 'neg'}>{p.netChips >= 0 ? '+' : '−'}{money(Math.abs(p.netChips))}</span>lifetime</div>
          <div><span>{money(p.biggestPotWon)}</span>biggest pot</div>
          <div title="Your best result in one game so far"><span className={bestSession(p) > 0 ? 'pos' : ''}>{bestSession(p) > 0 ? `+${money(bestSession(p))}` : '–'}</span>best game</div>
          <div><span>{p.bestStreak}</span>best win streak</div>
          <div><span>{p.busts}</span>busts</div>
          <div><span>{p.tournamentsWon}/{p.tournamentsPlayed}</span>tournaments won</div>
        </div>
      </section>

      <section className="stats-card">
        <h3>Your style</h3>
        <StyleCard p={p} />
      </section>

      <section className="stats-card">
        <h3>🎓 Coach's notebook</h3>
        <CoachNotebook p={p} chat={chat} />
      </section>

      <section className="stats-card">
        <h3>Coach's report card</h3>
        {graded === 0 ? (
          <p className="muted">After each hand the coach grades your decisions. Play a few hands to see your report.</p>
        ) : (
          <div className="style-rows">
            <span className="v-good">✓ Good</span><Bar value={grades.good} max={graded} className="fill-good" /><b>{pct(grades.good, graded)}%</b>
            <span className="v-ok">≈ Fine</span><Bar value={grades.ok} max={graded} className="fill-ok" /><b>{pct(grades.ok, graded)}%</b>
            <span className="v-mistake">✗ Worth a look</span><Bar value={grades.mistake} max={graded} className="fill-mistake" /><b>{pct(grades.mistake, graded)}%</b>
          </div>
        )}
      </section>

      <section className="stats-card">
        <h3>The regulars <span className="muted">{Object.keys(p.rivals).length} of {CAST.length} met</span></h3>
        {Object.keys(p.rivals).length === 0 ? (
          <p className="muted">The same characters keep turning up at your tables. Play with them and rivalries will build up here.</p>
        ) : (
          <div className="rival-list">
            {CAST.filter((c) => p.rivals[c.id])
              .sort((a, b) => p.rivals[b.id].hands - p.rivals[a.id].hands)
              .map((c) => {
                const r = p.rivals[c.id];
                const tag = rivalryLabel(r);
                return (
                  <div key={c.id} className="rival-row" title={c.bio}>
                    <span className="ach-icon">{c.avatar}</span>
                    <div className="rival-who">
                      <strong>{c.name}</strong> <span className="muted">"{c.nickname}" · {getPersonality(c.personalityId).name}</span>
                      {Object.entries(p.tellNotes[c.id] ?? {}).map(([cueId, n]) => {
                        const cue = getCue(cueId);
                        return cue ? (
                          <div key={cueId} className="small tell-note">
                            {cue.icon} When {c.name} {cue.text}: strong {n.strong}, weak {n.weak}
                          </div>
                        ) : null;
                      })}
                      <div className="small muted">
                        {r.hands} hands · showdowns {r.beatThem}-{r.showdowns - r.beatThem} ·{' '}
                        <span className={r.net > 0 ? 'pos' : r.net < 0 ? 'neg' : ''}>{r.net >= 0 ? '+' : '−'}{money(Math.abs(Math.round(r.net)))}</span>
                      </div>
                    </div>
                    {tag && <span className={`rival-tag rival-${tag.label === 'Nemesis' ? 'nemesis' : tag.label === 'Rival' ? 'rival' : 'pigeon'}`}>{tag.icon} {tag.label}</span>}
                  </div>
                );
              })}
          </div>
        )}
      </section>

      <section className="stats-card">
        <h3>By game</h3>
        <table className="stats-table">
          <thead>
            <tr><th>Game</th><th>Hands</th><th>Won</th><th>Net</th></tr>
          </thead>
          <tbody>
            {listVariants().map((v) => {
              const g = p.byGame[v.id];
              return (
                <tr key={v.id} className={g ? '' : 'muted'}>
                  <td>{v.name}</td>
                  <td>{g?.hands ?? 0}</td>
                  <td>{g ? `${pct(g.won, g.hands)}%` : '–'}</td>
                  <td className={g && g.net > 0 ? 'pos' : g && g.net < 0 ? 'neg' : ''}>{g ? `${g.net >= 0 ? '+' : '−'}${money(Math.abs(g.net))}` : '–'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <section className="stats-card">
        <h3>Showdowns won with</h3>
        <div className="style-rows">
          {[...Array(9).keys()].reverse().map((c) => (
            <Row key={c} label={CATEGORY_NAMES[c as HandCategory]} value={p.winningHands[c] ?? 0} max={handMax} />
          ))}
        </div>
      </section>

      <section className="stats-card">
        <h3>Achievements <span className="muted">{earned} of {ACHIEVEMENTS.length}</span></h3>
        <div className="ach-grid">
          {ACHIEVEMENTS.map((a) => {
            const at = p.achievements[a.id];
            return (
              <div key={a.id} className={`ach ${at ? 'ach-on' : ''}`} title={at ? `Earned ${new Date(at).toLocaleDateString()}` : 'Not earned yet'}>
                <span className="ach-icon">{at ? a.icon : '🔒'}</span>
                <div>
                  <strong>{a.name}</strong>
                  <div className="small muted">{a.description}</div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
      {onReset && (
        <section className="stats-card stats-reset">
          <button className="btn btn-small btn-fold" onClick={() => setConfirmReset(true)}>Reset rating & stats…</button>
        </section>
      )}
    </div>
  );
}

function Row({ label, value, max }: { label: string; value: number; max: number }) {
  return (
    <>
      <span>{label}</span>
      <Bar value={value} max={max} />
      <b>{value}</b>
    </>
  );
}
