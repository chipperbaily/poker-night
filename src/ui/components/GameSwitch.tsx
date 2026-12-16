import { WildPicker } from './WildPicker';
import { getVariant, listVariants } from '../../engine';
import { bettingFor, GameSession, GameSettings, GameSwitch, handInProgress, mixGames, nextDealerSeat } from '../../session';

const SWITCH_MODES: { v: GameSwitch; label: string; what: string }[] = [
  { v: 'fixed', label: 'Stay on one game', what: 'The game only changes when you pick a new one.' },
  { v: 'rotate', label: 'Rotate each orbit', what: 'A new game once the button has gone all the way round the table.' },
  { v: 'dealer', label: "Dealer's choice", what: 'Whoever deals calls the game. On your deal, you pick.' },
];

/** Between hands: what the next hand will be, and a quick way to change it. */
export function NextGameRow({ session, onPick, onMore }: { session: GameSession; onPick: (id: string | null) => void; onMore: () => void }) {
  const mode = session.settings.gameSwitch ?? 'fixed';
  const dealer = session.game.seats[nextDealerSeat(session.game)];
  const current = session.nextGame ?? session.game.config.variantId;
  // Dealer's choice with a bot dealing: the bot calls the game.
  if (mode === 'dealer' && !dealer.isHuman) {
    return (
      <div className="next-game-row">
        <span className="muted">Dealer's choice: {dealer.name} deals next and calls the game.</span>
      </div>
    );
  }
  return (
    <div className={`next-game-row ${mode === 'dealer' ? 'your-deal' : ''} ${mode === 'fixed' && !session.nextGame ? 'next-game-optional' : ''}`}>
      <span>{mode === 'dealer' ? 'Your deal! Pick the game:' : 'Next hand:'}</span>
      <select value={current} onChange={(e) => onPick(e.target.value)} aria-label="Game for the next hand">
        {listVariants().map((v) => (
          <option key={v.id} value={v.id}>
            {v.name}
          </option>
        ))}
      </select>
      <button className="btn btn-small" onClick={onMore} title="Game switching options">
        ⋯
      </button>
    </div>
  );
}

export function GameSwitchDialog({
  session,
  onPick,
  onChange,
  onClose,
  onRules,
}: {
  session: GameSession;
  onPick: (id: string | null) => void;
  onChange: (p: Partial<GameSettings>) => void;
  onClose: () => void;
  onRules: () => void;
}) {
  const { settings } = session;
  const mode = settings.gameSwitch ?? 'fixed';
  const cur = session.game.config.variantId;
  const next = session.nextGame ?? (handInProgress(session) ? null : cur);
  const mix = mixGames(settings);
  const toggleMix = (id: string) => {
    const set = mix.includes(id) ? mix.filter((x) => x !== id) : [...mix, id];
    // Keep at least two games in the mix.
    if (set.length >= 2) onChange({ mixGames: listVariants().map((v) => v.id).filter((x) => set.includes(x)) });
  };
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Switch games</h3>
          <button className="btn btn-small" onClick={onClose}>✕</button>
        </div>
        <p className="muted">
          Playing <strong>{getVariant(cur).name}</strong>.{' '}
          <button className="link-btn" onClick={onRules}>How to play it</button>
        </p>
        <div className="field">
          <span>Next hand</span>
          <div className="game-grid">
            {listVariants().map((v) => (
              <button
                key={v.id}
                className={`game-pick ${next === v.id ? 'on' : ''}`}
                onClick={() => onPick(v.id === cur && !handInProgress(session) ? null : v.id)}
                title={v.summary}
              >
                <strong>{v.name}</strong>
                <small className="muted">{bettingFor(settings, v.id).replace('-', ' ')}</small>
              </button>
            ))}
          </div>
          <small className="muted">
            {session.nextGame
              ? `${getVariant(session.nextGame).name} starts with the next hand. Your chips and the players stay.`
              : 'Pick a game and it starts with the next hand, same table, same chips.'}
          </small>
        </div>
        <div className="field">
          <span>Game changes</span>
          <div className="choice">
            {SWITCH_MODES.map((m) => (
              <button key={m.v} className={mode === m.v ? 'on' : ''} onClick={() => onChange({ gameSwitch: m.v })}>
                {m.label}
              </button>
            ))}
          </div>
          <small className="muted">{SWITCH_MODES.find((m) => m.v === mode)!.what}</small>
        </div>
        {mode !== 'fixed' && (
          <div className="field">
            <span>Games in the mix</span>
            <div className="mix-list">
              {listVariants().map((v) => (
                <label key={v.id} className="field-check">
                  <input type="checkbox" checked={mix.includes(v.id)} onChange={() => toggleMix(v.id)} />
                  <span>{v.name}</span>
                </label>
              ))}
            </div>
          </div>
        )}
        <WildPicker value={session.settings.wild} variantId={next ?? cur} onChange={(w) => onChange({ wild: w })} />
        <small className="muted">Wild-card changes start with the next hand.</small>
      </div>
    </div>
  );
}
