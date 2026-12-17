import { useState } from 'react';
import { RulesDialog } from '../components/RulesDialog';
import { ShareDialog } from '../components/ShareDialog';
import { SaveStore, SaveSummary, SlotId } from '../../storage/saves';
import { money } from '../describe';
import { PlayerProfile, rankOf, ratingTitle, tableLevel, TABLES, TablePreset, tableUnlocked } from '../../session';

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
  /** Your ranked tier, once known. */
  ranked: { icon: string; name: string } | null;
  /** Friends online right now (0 if you haven't set up Friends). */
  friendsOnline: number;
  onTable: (t: TablePreset) => void;
  onLoad: (slot: SlotId) => void;
  onDelete: (slot: SlotId) => void;
}

export function HomeScreen({ saves, profile, onQuickStart, onNewGame, onStats, onPractice, onOnline, onFriends, onRanked, ranked, friendsOnline, onTable, onLoad, onDelete }: Props) {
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
            Continue <span className={`play-tag ${auto.play}`}>{auto.play === 'ranked' ? '🏆 Ranked' : '🎲 Casual'}</span>
            <span className="btn-sub">
              {money(auto.chips)} · {auto.handsPlayed} hands · {auto.stakes}
            </span>
          </button>
        )}
        <button className={`btn ${auto ? 'btn-call' : 'btn-raise'} btn-big`} onClick={onQuickStart}>
          Quick game
          <span className="btn-sub">🎲 Casual · 5 bots · $1,000 · $5/$10 No Limit</span>
        </button>
        <div className="home-modes">
          <button className="btn btn-call home-mode" onClick={onNewGame}>
            <span className="home-mode-icon">🎲</span>
            <strong>Custom game</strong>
            <small>Any game, bots and stakes</small>
          </button>
          <button className="btn btn-call home-mode ranked-home-btn" onClick={onRanked}>
            <span className="home-mode-icon">🏆</span>
            <strong>Ranked</strong>
            <small>{ranked ? `${ranked.icon} ${ranked.name} · weekly board` : 'Weekly board with friends'}</small>
          </button>
          <button className="btn btn-call home-mode" onClick={onOnline}>
            <span className="home-mode-icon">👥</span>
            <strong>Play with friends</strong>
            <small>Room code; bots fill seats</small>
          </button>
          <button className="btn btn-call home-mode" onClick={onPractice}>
            <span className="home-mode-icon">🎯</span>
            <strong>Practice</strong>
            <small>Daily challenge and coach spots</small>
          </button>
        </div>
        <div className="home-small-btns">
          <button className="btn btn-small" onClick={onFriends}>
            👫 Friends{friendsOnline ? <span className="tab-online"> · {friendsOnline}<span className="presence on" /></span> : ''}
          </button>
          <button className="btn btn-small" onClick={onStats}>
            📊 Stats
          </button>
          <button className="btn btn-small" onClick={() => setRules(true)}>
            📖 Rules
          </button>
          <button className="btn btn-small" onClick={() => setShare(true)}>
            📲 Share
          </button>
        </div>
      </div>
      <ProfileStrip p={profile} onClick={onStats} />
      {share && <ShareDialog onClose={() => setShare(false)} />}
      <details className="tables">
        <summary>More tables <span className="muted small">· {TABLES.length} ready-made casual tables, from easy to expert</span></summary>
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
      </details>
      {rules && <RulesDialog onClose={() => setRules(false)} />}
      {slots.length > 0 && (
        <div className="save-list">
          <h3>Saved games</h3>
          {slots.map((s) => (
            <div key={s.slot} className="save-row">
              <div>
                <strong>Slot {s.slot}</strong> · {s.playerName} · {money(s.chips)} · {s.handsPlayed} hands · {s.opponents} opponents · {s.play === 'ranked' ? '🏆 Ranked' : '🎲 Casual'} {s.mode}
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

/** Your casual rating in one line; tap for the full record on the Stats screen. */
function ProfileStrip({ p, onClick }: { p: PlayerProfile; onClick: () => void }) {
  const r = rankOf(p.rating);
  return (
    <button className="profile-strip" onClick={onClick} title="Your casual rating: it moves with every casual game. Tap for your stats.">
      <span className="profile-strip-rating">⭐ {Math.round(p.rating).toLocaleString()}</span>
      <span className="muted small">Casual rating</span>
      <span>{r.icon} {r.title}</span>
      {r.next && <span className="muted small">{Math.ceil(r.next.min - p.rating)} to {r.next.title}</span>}
      <span className="muted small">{p.handsPlayed.toLocaleString()} hands · {p.netChips >= 0 ? '+' : '−'}{money(Math.abs(p.netChips))} lifetime ›</span>
    </button>
  );
}
