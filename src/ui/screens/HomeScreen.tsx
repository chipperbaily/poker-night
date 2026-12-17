import { useState } from 'react';
import { RulesDialog } from '../components/RulesDialog';
import { ShareDialog } from '../components/ShareDialog';
import { SaveStore, SaveSummary, SlotId } from '../../storage/saves';
import { money } from '../describe';
import { bestSession, PlayerProfile, rankOf, ratingTitle, tableLevel, TABLES, TablePreset, tableUnlocked } from '../../session';

interface Props {
  store: SaveStore;
  saves: SaveSummary[];
  profile: PlayerProfile;
  onQuickStart: () => void;
  onNewGame: () => void;
  onStats: () => void;
  onPractice: () => void;
  onOnline: () => void;
  onFriends: () => void;
  onRanked: () => void;
  /** Friends online right now (0 if you haven't set up Friends). */
  friendsOnline: number;
  onTable: (t: TablePreset) => void;
  onLoad: (slot: SlotId) => void;
  onDelete: (slot: SlotId) => void;
}

export function HomeScreen({ saves, profile, onQuickStart, onNewGame, onStats, onPractice, onOnline, onFriends, onRanked, friendsOnline, onTable, onLoad, onDelete }: Props) {
  const auto = saves.find((s) => s.slot === 'auto');
  const slots = saves.filter((s) => s.slot !== 'auto');
  const [rules, setRules] = useState(false);
  const [share, setShare] = useState(false);
  return (
    <>
    {/* The same top bar as the game screen, so ☰ sits in exactly the same spot on both. */}
    <header className="topbar topbar-home">
      {auto ? (
        <button className="btn btn-small nav-toggle" onClick={() => onLoad('auto')} title="Back to your game">
          ☰<span className="hide-narrow"> Game</span>
        </button>
      ) : (
        <span />
      )}
    </header>
    <div className="home">
      <h1 className="logo">♠ Chipper's Poker Night ♥</h1>
      <p className="tagline">Hold'em, Omaha, Stud, Draw and more, against bots that think for themselves.</p>
      <div className="home-actions">
        {auto && (
          <button className="btn btn-raise btn-big" onClick={() => onLoad('auto')}>
            Continue
            <span className="btn-sub">
              {money(auto.chips)} · {auto.handsPlayed} hands · {auto.stakes}
            </span>
          </button>
        )}
        <button className={`btn ${auto ? 'btn-call' : 'btn-raise'} btn-big`} onClick={onQuickStart}>
          Quick game
          <span className="btn-sub">🎲 Casual · 5 bots · $1,000 · $5/$10 No Limit</span>
        </button>
        <button className="btn btn-call btn-big" onClick={onNewGame}>
          New custom game
          <span className="btn-sub">Choose the game, opponents, stakes, limits, mode</span>
        </button>
        <button className="btn btn-call btn-big ranked-home-btn" onClick={onRanked}>
          🏆 Ranked
          <span className="btn-sub">Classic games · Real table · weekly board and monthly tiers with friends</span>
        </button>
        <button className="btn btn-call btn-big" onClick={onOnline}>
          👥 Play with friends
          <span className="btn-sub">Make a room, share the 5-digit code; bots fill empty seats</span>
        </button>
        <button className="btn btn-call btn-big" onClick={onFriends}>
          👫 Friends & leaderboard
          <span className="btn-sub">{friendsOnline ? `${friendsOnline} friend${friendsOnline === 1 ? '' : 's'} online now · ` : ''}Friend codes, invites, this week's winners</span>
        </button>
        <button className="btn btn-call btn-big" onClick={onPractice}>
          🎯 Practice & daily challenge
          <span className="btn-sub">Key decisions with the coach, plus a new spot every day</span>
        </button>
        <div className="home-small-btns">
          <button className="btn btn-small" onClick={onStats}>
            📊 Stats & achievements
          </button>
          <button className="btn btn-small" onClick={() => setRules(true)}>
            📖 Hand rankings & rules
          </button>
          <button className="btn btn-small" onClick={() => setShare(true)}>
            📲 Share / play on phone
          </button>
        </div>
      </div>
      <ProfileCard p={profile} />
      {share && <ShareDialog onClose={() => setShare(false)} />}
      <div className="tables">
        <h3>Tables</h3>
        <div className="table-grid">
          {TABLES.map((t) => {
            const open = tableUnlocked(t, profile);
            return (
              <button key={t.id} className={`table-tile ${open ? '' : 'locked'}`} disabled={!open} onClick={() => onTable(t)}>
                <span className="table-icon">{t.icon}</span>
                <strong>{t.name}</strong>
                <span className="small muted">{t.blurb}</span>
                <span className={`small table-level ${t.minRating > profile.rating ? 'table-stretch' : ''}`}>
                  {tableLevel(t)}
                  {t.minRating > 0 && <> · suggested ⭐{t.minRating.toLocaleString()}+ ({ratingTitle(t.minRating)})</>}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      {rules && <RulesDialog onClose={() => setRules(false)} />}
      {slots.length > 0 && (
        <div className="save-list">
          <h3>Saved games</h3>
          {slots.map((s) => (
            <div key={s.slot} className="save-row">
              <div>
                <strong>Slot {s.slot}</strong> · {s.playerName} · {money(s.chips)} · {s.handsPlayed} hands · {s.opponents} opponents · {s.mode}
                <div className="muted small">{s.stakes} · saved {new Date(s.savedAt).toLocaleString()}</div>
              </div>
              <div className="save-row-btns">
                <button className="btn btn-small" onClick={() => onLoad(s.slot)}>Load</button>
                <button className="btn btn-small btn-fold" onClick={() => onDelete(s.slot)}>Delete</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
    </>
  );
}

function ProfileCard({ p }: { p: PlayerProfile }) {
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '–');
  const hist = p.ratingHistory.slice(-40);
  const lo = Math.min(...hist, p.rating) - 5;
  const hi = Math.max(...hist, p.rating) + 5;
  const pts = hist.map((r, i) => `${(i / Math.max(1, hist.length - 1)) * 100},${30 - ((r - lo) / (hi - lo)) * 30}`).join(' ');
  return (
    <div className="profile-card">
      <div className="profile-rating">
        <div className="big">⭐ {Math.round(p.rating).toLocaleString()}</div>
        <div className="title">{rankOf(p.rating).icon} {ratingTitle(p.rating)}</div>
        {rankOf(p.rating).next && (
          <div className="muted small">{Math.ceil(rankOf(p.rating).next!.min - p.rating)} to {rankOf(p.rating).next!.title}</div>
        )}
        <div className="muted small">Peak {Math.round(p.peakRating).toLocaleString()}</div>
      </div>
      {hist.length > 1 && (
        <svg className="sparkline" viewBox="0 0 100 30" preserveAspectRatio="none" aria-label="Rating trend">
          <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
        </svg>
      )}
      <div className="profile-stats">
        <div><span>{p.handsPlayed.toLocaleString()}</span>hands</div>
        <div><span>{pct(p.handsWon, p.handsPlayed)}</span>won</div>
        <div><span>{pct(p.showdownsWon, p.showdowns)}</span>showdowns won</div>
        <div><span className={p.netChips >= 0 ? 'pos' : 'neg'}>{p.netChips >= 0 ? '+' : '−'}{money(Math.abs(p.netChips))}</span>lifetime</div>
        <div><span>{money(p.biggestPotWon)}</span>biggest pot</div>
        <div title="Your best result in one game so far"><span>{bestSession(p) > 0 ? money(bestSession(p)) : '–'}</span>best game</div>
        <div><span>{p.busts}</span>busts</div>
        {p.tournamentsPlayed > 0 && <div><span>{p.tournamentsWon}/{p.tournamentsPlayed}</span>tournaments won</div>}
      </div>
    </div>
  );
}
