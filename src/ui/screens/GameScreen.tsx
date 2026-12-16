import { useEffect, useState } from 'react';
import { canStartHand } from '../../engine';
import { BOT_SPEEDS, GameSession, HUMAN_SEAT } from '../../session';
import { blindLevelFor } from '../../session/tournament';
import { ChatService, getStoredApiKey, setStoredApiKey } from '../../chat/chat';
import { SaveStore, SLOT_IDS, SlotId } from '../../storage/saves';
import { useGame } from '../useGame';
import { money } from '../describe';
import { Table } from '../components/Table';
import { ActionBar } from '../components/ActionBar';
import { ResultPanel } from '../components/ResultPanel';
import { SidePanel } from '../components/SidePanel';

interface Props {
  initial: GameSession;
  store: SaveStore;
  chat: ChatService;
  onExit: () => void;
  onNewGame: () => void;
  onApiKeyChange: (key: string) => void;
}

export function GameScreen({ initial, store, chat, onExit, onNewGame, onApiKeyChange }: Props) {
  const g = useGame(initial, store, chat);
  const { session, legal, humanTurn } = g;
  const [dialog, setDialog] = useState<null | 'save' | 'settings'>(null);
  const [toast, setToast] = useState<string | null>(null);
  const hand = session.game.hand;
  const me = session.game.seats[HUMAN_SEAT];
  const handOver = !hand || hand.phase === 'complete';
  const canDeal = handOver && session.status === 'playing' && canStartHand(session.game);

  // Deal the first hand straight away for a brand-new game.
  useEffect(() => {
    if (!session.game.hand && session.status === 'playing') g.deal();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Space / Enter deals the next hand.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if ((e.key === ' ' || e.key === 'Enter') && canDeal) {
        e.preventDefault();
        g.deal();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canDeal, g]);

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2000);
  };

  const level =
    session.settings.mode === 'tournament'
      ? blindLevelFor(Math.max(1, session.game.handsPlayed), session.settings.handsPerLevel, session.settings.smallBlind, session.settings.bigBlind)
      : null;

  return (
    <div className="game">
      <header className="topbar">
        <button className="btn btn-small" onClick={onExit}>☰ Menu</button>
        <div className="topbar-info">
          {hand ? `Hand #${hand.number}` : 'New table'} · Blinds {money(session.game.config.smallBlind)}/{money(session.game.config.bigBlind)}
          {level && ` · Level ${level.level}`} · {session.settings.bettingId.replace('-', ' ')}
        </div>
        <div className="topbar-btns">
          <button className="btn btn-small" onClick={() => setDialog('save')}>Save</button>
          <button className="btn btn-small" onClick={() => setDialog('settings')}>⚙</button>
        </div>
      </header>

      <main className="game-main">
        <div className="table-area">
          <Table session={session} thinking={g.thinking} />
          <div className="controls">
            {session.status !== 'playing' ? (
              <EndPanel session={session} onRebuy={g.rebuy} onNewGame={onNewGame} onExit={onExit} />
            ) : humanTurn && legal ? (
              <ActionBar legal={legal} stack={me.stack} betThisStreet={me.betThisStreet} bigBlind={session.game.config.bigBlind} onAct={g.humanAct} />
            ) : hand?.phase === 'complete' && hand.result ? (
              <ResultPanel result={hand.result} seats={session.game.seats} onNext={g.deal} canDeal={canDeal} autoDeal={session.settings.autoDeal} />
            ) : (
              <div className="waiting">
                {g.thinking !== null
                  ? `Waiting for ${session.game.seats[g.thinking].name}…`
                  : hand?.phase === 'street-end'
                    ? hand.street === 'river' || session.game.seats.filter((p) => p.status === 'active' || p.status === 'allin').length < 2
                      ? 'Betting is over…'
                      : 'Betting round over. Next card coming…'
                    : ''}
                {me.status === 'folded' && ' You folded. Fast-forwarding to the end of the hand.'}
              </div>
            )}
          </div>
        </div>
        <SidePanel session={session} chatEnabled={chat.enabled} onSendChat={g.sendChat} />
      </main>

      {dialog === 'save' && (
        <Modal title="Save game" onClose={() => setDialog(null)}>
          <p className="muted">Your game also autosaves after every hand. Pick a slot to keep a copy.</p>
          {SLOT_IDS.filter((s) => s !== 'auto').map((slot) => {
            const existing = store.list().find((x) => x.slot === slot);
            return (
              <button
                key={slot}
                className="btn btn-call save-slot"
                onClick={() => {
                  g.saveTo(slot as SlotId);
                  setDialog(null);
                  flash(`Saved to slot ${slot}`);
                }}
              >
                Slot {slot}
                <span className="btn-sub">
                  {existing ? `Overwrite: ${money(existing.chips)}, ${existing.handsPlayed} hands, ${new Date(existing.savedAt).toLocaleString()}` : 'Empty'}
                </span>
              </button>
            );
          })}
        </Modal>
      )}

      {dialog === 'settings' && (
        <SettingsDialog
          session={session}
          onClose={() => setDialog(null)}
          onChange={g.updateSettings}
          onApiKeyChange={onApiKeyChange}
        />
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

function EndPanel({ session, onRebuy, onNewGame, onExit }: { session: GameSession; onRebuy: () => void; onNewGame: () => void; onExit: () => void }) {
  const msg =
    session.status === 'won'
      ? `🏆 You won! You beat every bot in ${session.game.handsPlayed} hands.`
      : session.status === 'lost'
        ? `You're out of the tournament after ${session.game.handsPlayed} hands.`
        : `You're out of chips.`;
  return (
    <div className="end-panel">
      <div className="result-head">{msg}</div>
      {session.game.hand?.result && <div className="result-summary">{session.game.hand.result.summary.join(' · ')}</div>}
      <div className="action-buttons">
        {session.status === 'busted' && (
          <button className="btn btn-raise" onClick={onRebuy}>
            Rebuy {money(session.settings.startingStack)}
          </button>
        )}
        <button className="btn btn-call" onClick={onNewGame}>New game</button>
        <button className="btn btn-fold" onClick={onExit}>Menu</button>
      </div>
    </div>
  );
}

function SettingsDialog({
  session,
  onClose,
  onChange,
  onApiKeyChange,
}: {
  session: GameSession;
  onClose: () => void;
  onChange: (p: Partial<GameSession['settings']>) => void;
  onApiKeyChange: (k: string) => void;
}) {
  const [key, setKey] = useState(getStoredApiKey());
  return (
    <Modal title="Settings" onClose={onClose}>
      <div className="field">
        <span>Bot speed</span>
        <div className="choice">
          {BOT_SPEEDS.map((b) => (
            <button key={b.ms} className={session.settings.botDelayMs === b.ms ? 'on' : ''} onClick={() => onChange({ botDelayMs: b.ms })}>
              {b.label}
            </button>
          ))}
        </div>
      </div>
      <label className="field field-check">
        <input type="checkbox" checked={session.settings.autoDeal} onChange={(e) => onChange({ autoDeal: e.target.checked })} />
        <span>Deal the next hand automatically</span>
      </label>
      <div className="field">
        <span>Bot table talk (Claude)</span>
        <small className="muted">
          Optional. Paste a Claude API key from console.anthropic.com to let bots chat. The key stays in this browser only; each chat line is a small paid API call. Bots' poker decisions never use it.
        </small>
        <input type="password" value={key} placeholder="sk-ant-…" onChange={(e) => setKey(e.target.value)} />
        <div className="setup-btns">
          <button
            className="btn btn-small"
            onClick={() => {
              setStoredApiKey(key);
              onApiKeyChange(key);
              onClose();
            }}
          >
            Save key
          </button>
          {key && (
            <button
              className="btn btn-small btn-fold"
              onClick={() => {
                setKey('');
                setStoredApiKey('');
                onApiKeyChange('');
              }}
            >
              Turn off chat
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="btn btn-small" onClick={onClose}>✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}
