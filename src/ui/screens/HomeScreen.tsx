import { SaveStore, SaveSummary, SlotId } from '../../storage/saves';
import { money } from '../describe';

interface Props {
  store: SaveStore;
  saves: SaveSummary[];
  onQuickStart: () => void;
  onNewGame: () => void;
  onLoad: (slot: SlotId) => void;
  onDelete: (slot: SlotId) => void;
}

export function HomeScreen({ saves, onQuickStart, onNewGame, onLoad, onDelete }: Props) {
  const auto = saves.find((s) => s.slot === 'auto');
  const slots = saves.filter((s) => s.slot !== 'auto');
  return (
    <div className="home">
      <h1 className="logo">♠ Hold'em Table ♥</h1>
      <p className="tagline">Texas Hold'em against bots that think for themselves.</p>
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
          <span className="btn-sub">5 bots · $1,000 · $5/$10 No Limit</span>
        </button>
        <button className="btn btn-call btn-big" onClick={onNewGame}>
          New custom game
          <span className="btn-sub">Choose opponents, stakes, limits, mode</span>
        </button>
      </div>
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
  );
}
