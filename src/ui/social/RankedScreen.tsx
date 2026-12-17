/**
 * 🏆 Ranked: your tier and skill, this week's bankroll, the game to play, and
 * the ranked board. Casual play stays on the home screen as before.
 */
import { useEffect, useState } from 'react';
import { getVariant } from '../../engine';
import { BOT_SKILL, rankedGameLabel, rankedGames, rebuyFeeDollars, RANKED_MIN_HANDS, RANKED_STACK, TIERS } from '../../session';
import { loadBankroll } from '../../storage/ranked';
import { useEscape } from '../components/useEscape';
import { money } from '../describe';
import { RankedBoard, RankedStanding } from './RankedBoard';
import { accountBankroll, ensureAccount, rankedBoard, socialAvailable, useSocial } from './socialClient';

interface Props {
  onBack: () => void;
  onPlay: (variantId: string) => void;
}

const LAST_GAME = 'holdem.rankedGame';

export function RankedScreen({ onBack, onPlay }: Props) {
  const s = useSocial();
  useEscape(onBack);
  const [error, setError] = useState<string | null>(null);
  const [game, setGame] = useState(() => {
    const g = localStorage.getItem(LAST_GAME);
    return g && rankedGames().includes(g) ? g : 'holdem';
  });
  useEffect(() => {
    if (!socialAvailable()) return;
    ensureAccount()
      .then(() => rankedBoard())
      .catch((e) => setError(e.message));
  }, []);
  // Your account's bankroll when the server has answered (it follows you between devices).
  const bank = accountBankroll(loadBankroll());
  const tier = s.ranked?.tier ?? 0;
  const lineup = TIERS[tier].lineup;
  const busted = bank.stack <= 0;
  const rebuys = bank.rebuys;
  const fee = rebuyFeeDollars(rebuys + 1);
  const play = () => {
    localStorage.setItem(LAST_GAME, game);
    onPlay(game);
  };
  return (
    <div className="setup friends-screen">
      <div className="friends-head">
        <button className="btn btn-small" onClick={onBack}>← Back</button>
        <h2>🏆 Ranked</h2>
      </div>
      {!socialAvailable() && <div className="online-error">Ranked results need the online server, which isn't switched on in this copy of the game. You can still play, but nothing will count.</div>}
      {error && <div className="online-error">{error} Ranked hands you play now may not count.</div>}
      {s.ranked ? <RankedStanding me={s.ranked} /> : socialAvailable() && !error ? <p className="muted">Loading your rank…</p> : null}

      <section className="friends-card">
        <div className="field">
          <span>Game</span>
          <div className="game-grid">
            {rankedGames().map((id) => (
              <button key={id} type="button" className={`game-pick ${game === id ? 'on' : ''}`} onClick={() => setGame(id)}>
                <strong>{getVariant(id).name}</strong>
                <small className="muted">{rankedGameLabel(id).split(' · ')[1]}</small>
              </button>
            ))}
          </div>
        </div>
        <p className="small">
          Your table ({TIERS[tier].icon} {TIERS[tier].name}): {countLevels(lineup)} · $5/$10 · Real table mode (no coach, hints or undo).
        </p>
        <p className="small">
          This week's bankroll: <b>{money(Math.max(0, bank.stack))}</b>
          {rebuys > 0 && <span className="muted"> · {rebuys} rebuy{rebuys === 1 ? '' : 's'}</span>}
          {busted && <> · you're out of chips</>}
        </p>
        <div className="setup-btns">
          <button className="btn btn-raise btn-big" onClick={play}>
            {busted ? `Rebuy ${money(RANKED_STACK)} and play` : 'Play ranked'}
            <span className="btn-sub">{busted ? (fee ? `+${money(fee)} rebuy fee, taken off your week` : 'First rebuy this week: no fee') : `${getVariant(game).name} · your chips carry over all week`}</span>
          </button>
        </div>
      </section>

      {s.account && <RankedBoard compact />}

      <section className="friends-card small">
        <h3>How ranked works</h3>
        <ul>
          <li>Only the classic games count, at fixed $5/$10 stakes with each game's usual betting. Fun variations, wild cards and other stakes stay in Casual.</li>
          <li>Real table mode is always on: no coach, odds, hints, peeking at folded hands or undo.</li>
          <li>Every Monday everyone's bankroll resets to $1,000 and the weekly board starts again. The board ranks your net for the week, counting every rebuy.</li>
          <li>Rebuy whenever you run out. The first rebuy each week is free; after that each costs a little more (10% of a buy-in, then 20%, up to 50%).</li>
          <li>You need {RANKED_MIN_HANDS} ranked hands in a week to place on the board, so one lucky night can't top it.</li>
          <li>Your skill rating never resets. It rises when you beat what's expected against your opponents, so beating Hard bots (rated {BOT_SKILL.hard}) or people counts for more than beating Medium ones ({BOT_SKILL.medium}).</li>
          <li>Tiers ({TIERS.map((t) => `${t.icon} ${t.name}`).join(', ')}) follow your skill and run in monthly seasons. A bad month costs you one tier at most. Higher tiers seat more Hard bots.</li>
          <li>Ranked rooms with friends count too, marked 👥 on the board.</li>
        </ul>
      </section>
    </div>
  );
}

function countLevels(lineup: string[]): string {
  const n = (l: string) => lineup.filter((x) => x === l).length;
  return (['hard', 'medium', 'easy'] as const)
    .filter((l) => n(l))
    .map((l) => `${n(l)} ${l[0].toUpperCase()}${l.slice(1)}`)
    .join(' + ') + ' bots';
}
