/**
 * 🏆 The ranked board: you and your friends this week, by net result in big
 * blinds with every rebuy counted, plus tiers and skill ratings.
 */
import { useEffect, useState } from 'react';
import { RankedBoardResponse, RankedMe } from '../../online/social';
import { RANKED_BIG_BLIND, seasonName, TIERS } from '../../session';
import { rankedBoard, useSocial } from './socialClient';

/** Big blinds as dollars at ranked stakes, e.g. "+$2,400". */
export const rankedMoney = (units: number) => {
  const d = Math.round(units * RANKED_BIG_BLIND);
  return `${d > 0 ? '+' : d < 0 ? '−' : ''}$${Math.abs(d).toLocaleString()}`;
};

export const tierLabel = (t: number) => `${TIERS[t]?.icon ?? ''} ${TIERS[t]?.name ?? ''}`;

export function untilTime(ms: number): string {
  const left = ms - Date.now();
  if (left <= 0) return 'soon';
  const d = Math.floor(left / 86400000);
  const h = Math.floor((left % 86400000) / 3600000);
  return `${d ? `${d}d ` : ''}${h}h`;
}

/** Your tier, skill rating, season and week in one card. */
export function RankedStanding({ me }: { me: RankedMe }) {
  const next = TIERS[me.tier + 1];
  return (
    <div className="ranked-card">
      <div className="ranked-head">
        <span className="ranked-tier">{tierLabel(me.tier)}</span>
        <span title="Skill rating: never resets. Beating stronger opponents raises it more.">Skill <b>{me.skill.toLocaleString()}</b></span>
        {next && <span className="muted small">{Math.max(1, next.min - me.skill)} to {next.icon} {next.name}</span>}
      </div>
      <div className="tier-ladder" aria-label="Tiers">
        {TIERS.map((t, i) => (
          <span key={t.id} className={i === me.tier ? 'on' : ''}>
            {t.icon} {t.name}
          </span>
        ))}
      </div>
      <div className="ranked-stats">
        <div>
          <span className={me.week.units > 0 ? 'pos' : me.week.units < 0 ? 'neg' : ''}>{rankedMoney(me.week.units)}</span>this week
        </div>
        <div>
          <span>{me.week.hands}</span>hands this week
        </div>
        <div>
          <span>{me.week.rebuys}</span>rebuys
        </div>
        <div>
          <span>{TIERS[me.peak]?.icon} {TIERS[me.peak]?.name}</span>season best
        </div>
      </div>
      <small className="muted">
        {seasonName(me.season)} season ends in {untilTime(me.seasonEnds)}.
        {me.floor > 0 && <> This season you can't drop below {tierLabel(me.floor)}.</>}
        {me.lastTier !== null && <> Last season you finished {tierLabel(me.lastTier)}.</>}
      </small>
    </div>
  );
}

export function RankedBoard({ compact }: { compact?: boolean }) {
  const [last, setLast] = useState(false);
  const [data, setData] = useState<RankedBoardResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setError(null);
    rankedBoard(last)
      .then((d) => live && setData(d))
      .catch((e) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [last]);
  const medal = ['🥇', '🥈', '🥉'];
  const { friends } = useSocial();
  return (
    <section className="friends-card">
      {!compact && data && <RankedStanding me={data.me} />}
      <div className="board-picks">
        <button className={`chip-btn ${!last ? 'on' : ''}`} onClick={() => setLast(false)}>This week</button>
        <button className={`chip-btn ${last ? 'on' : ''}`} onClick={() => setLast(true)}>Last week</button>
      </div>
      {error && <div className="online-error">{error}</div>}
      {data && (
        <>
          <table className="lb-table lb-ranked">
            <thead>
              <tr><th></th><th>Player</th><th>Net</th><th>Hands</th><th>Tier</th></tr>
            </thead>
            <tbody>
              {data.rows.map((r, i) => (
                <tr key={r.id} className={`${r.me ? 'me' : ''} ${r.qualified ? '' : 'lb-unqualified'}`}>
                  <td>{r.qualified ? medal[i] ?? i + 1 : ''}</td>
                  <td>
                    {r.name}{r.me ? ' (you)' : ''}
                    {r.rebuys > 0 && <span className="muted small"> · {r.rebuys} rebuy{r.rebuys === 1 ? '' : 's'}</span>}
                  </td>
                  <td className={r.units > 0 ? 'pos' : r.units < 0 ? 'neg' : ''} title={`${r.units} big blinds`}>{rankedMoney(r.units)}</td>
                  <td title={`🤖 ${r.hands - r.people} against bots · 👥 ${r.people} with people`}>
                    {r.hands}
                    {!r.qualified && <span className="muted small">/{data.minHands}</span>}
                    {r.hands > 0 && <span className="muted small"> {r.people > 0 ? (r.people === r.hands ? '👥' : '🤖👥') : '🤖'}</span>}
                  </td>
                  <td className="tier-badge" title={`Skill ${r.skill}`}>{TIERS[r.tier]?.icon}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {data.rows.length < 2 && (
            <p className="muted">
              {friends.length ? `Your friends show up here once they play a ranked hand ${last ? 'that' : 'this'} week.` : 'Add friends in the Friends tab to see how you stack up.'}
            </p>
          )}
          {!last && data.lastWinner && (
            <p className="small">
              👑 Last week's ranked winner: <b>{data.lastWinner.name}</b> ({rankedMoney(data.lastWinner.units)}
              {data.lastWinner.rebuys ? ` · ${data.lastWinner.rebuys} rebuys` : ''})
            </p>
          )}
          <small className="muted">
            {last ? 'Last week, Monday to Sunday.' : `Resets in ${untilTime(data.weekEnds)} (Monday 00:00 UTC), when everyone's bankroll goes back to $1,000.`} Net counts
            every chip won or lost at $5/$10, and rebuy fees. You place once you've played {data.minHands} ranked hands this week; until then you're shown faded. 🤖 = hands against bots, 👥 = with people.
          </small>
        </>
      )}
    </section>
  );
}
