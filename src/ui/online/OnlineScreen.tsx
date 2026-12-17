import { useEscape } from '../components/useEscape';
/**
 * Play with friends: create a room or join one with its five-digit code
 * (or straight from a shared link / QR code), wait in the lobby, then play
 * on the normal game screen with the room server running the table.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getDrawTurn, getLegalActions, getVariant, PlayerAction } from '../../engine';
import { GameSession, GameSettings, PlayerProfile } from '../../session';
import { describeSettings } from '../../online/room';
import { CODE_RE, MAX_SEATS, RoomInfo, ServerMsg, TURN_CHOICES } from '../../online/protocol';
import { ChatConfig, ChatService } from '../../chat/chat';
import { SaveStore } from '../../storage/saves';
import { QrCode } from '../components/ShareDialog';
import { NewGameScreen } from '../screens/NewGameScreen';
import { GameScreen, GameController, OnlineProps } from '../screens/GameScreen';
import { Standings } from './extras';
import { InviteFriendsList } from '../social/InviteToast';
import { syncAccountName } from '../social/socialClient';
import { setPresence } from '../social/socialClient';
import { ConnStatus, createRoom, findRoom, forgetRoom, getOnlineName, hasTokenFor, roomLink, roomServer, RoomConnection, setOnlineName, setUrlRoom } from './connection';

interface Props {
  /** A room code from a shared link. */
  code: string | null;
  /** Go straight to the seat (a friend's Join button or an invite), skipping the Join screen. */
  join?: boolean;
  initialSettings: Partial<GameSettings>;
  onExit: () => void;
  store: SaveStore;
  chat: ChatService;
  chatConfig: ChatConfig;
  onChatChange: (c: ChatConfig) => void;
  profile: PlayerProfile;
  onProfile: (p: PlayerProfile) => void;
}

export function OnlineScreen(props: Props) {
  // A friend's link shows "Join room 12345" with your name ready to change and one Join button.
  // Coming back to a room you're already in (a reload) goes straight to your seat.
  const [step, setStep] = useState<'menu' | 'setup' | 'room'>(() => (props.code && (props.join || hasTokenFor(props.code)) ? 'room' : 'menu'));
  const [name, setName] = useState(getOnlineName);
  /** The name to use: what's typed, or the saved one if the box was cleared. */
  const useName = () => {
    const n = name.trim() || getOnlineName();
    setOnlineName(n);
    syncAccountName(n);
    setName(n);
    return n;
  };
  const [code, setCode] = useState(props.code ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const server = roomServer();
  // Escape backs out of the Play-with-friends menu (setup has its own Back; a room needs Leave).
  useEscape(() => { setUrlRoom(null); props.onExit(); }, step === 'menu');

  const exit = () => {
    setUrlRoom(null);
    props.onExit();
  };

  if (step === 'setup') {
    return (
      <NewGameScreen
        online
        busy={busy}
        initial={{ ...props.initialSettings, playerName: name, autoDeal: true }}
        onBack={() => setStep('menu')}
        onStart={async (settings, turnSeconds) => {
          const n = settings.playerName.trim() || getOnlineName();
          setOnlineName(n);
          syncAccountName(n);
          setName(n);
          setBusy(true);
          setError(null);
          try {
            const c = await createRoom({ ...settings, playerName: n }, turnSeconds);
            setCode(c);
            setUrlRoom(c);
            setStep('room');
          } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not create a room.');
            setStep('menu');
          } finally {
            setBusy(false);
          }
        }}
      />
    );
  }
  if (step === 'room') {
    return (
      <OnlineRoom
        key={code}
        {...props}
        code={code}
        name={name.trim() || getOnlineName()}
        onLeave={(msg) => {
          forgetRoom(code);
          setUrlRoom(null);
          if (msg) {
            setError(msg);
            setStep('menu');
          } else props.onExit();
        }}
      />
    );
  }

  const join = async () => {
    const c = code.replace(/\D/g, '');
    if (!CODE_RE.test(c)) return setError('Room codes are 5 digits.');
    useName();
    setBusy(true);
    setError(null);
    try {
      const room = await findRoom(c);
      if (!room) return setError(`There's no room ${c}. Check the code with whoever made it.`);
      setCode(c);
      setUrlRoom(c);
      setStep('room');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not reach the room server.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="setup online-menu">
      <h2>{props.code ? `👥 Join room ${props.code}` : '👥 Play with friends'}</h2>
      {error && <div className="online-error">{error}</div>}
      {!server ? (
        <p className="muted">Online play isn't switched on in this copy of the game yet. (The room server still needs to be deployed.)</p>
      ) : (
        <>
          <label className="field">
            <span>Your name</span>
            <input value={name} maxLength={16} placeholder="So friends know it's you" onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} autoComplete="nickname" autoFocus={!!props.code} onKeyDown={(e) => e.key === 'Enter' && props.code && join()} />
          </label>
          <div className="field">
            <span>Join a room</span>
            <div className="join-row">
              <input
                className="code-input"
                value={code}
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={5}
                placeholder="12345"
                aria-label="Room code"
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 5))}
                onKeyDown={(e) => e.key === 'Enter' && join()}
              />
              <button className="btn btn-raise" disabled={busy || code.length !== 5} onClick={join}>
                {busy ? '…' : 'Join'}
              </button>
            </div>
            <small className="muted">Got a link or QR code from a friend? Just open it: it brings you straight here.</small>
          </div>
          <div className="field">
            <span>Or start one</span>
            <button
              className="btn btn-call btn-big"
              onClick={() => {
                useName();
                setError(null);
                setStep('setup');
              }}
            >
              Create a room
              <span className="btn-sub">You pick the game; friends join with a 5-digit code; bots fill empty seats</span>
            </button>
          </div>
        </>
      )}
      <div className="setup-btns">
        <button className="btn" onClick={exit}>Back</button>
      </div>
    </div>
  );
}

/** Connected to one room: the lobby until the game starts, then the table. */
function OnlineRoom({ code, name, onLeave, ...props }: Props & { code: string; name: string; onLeave: (msg?: string) => void }) {
  const [room, setRoom] = useState<RoomInfo | null>(null);
  const [view, setView] = useState<GameSession | null>(null);
  const [status, setStatus] = useState<ConnStatus>('connecting');
  const [rtt, setRtt] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const conn = useRef<RoomConnection | null>(null);
  const history = useRef<GameSession['history']>([]);
  /** When the server's countdowns were received, to count down locally. */
  const [receivedAt, setReceivedAt] = useState(Date.now());

  useEffect(() => {
    const c = new RoomConnection(code, name, {
      message: (m: ServerMsg) => {
        if (m.t === 'state') {
          setRoom(m.room);
          // The finished hands are only sent when they change.
          const view = m.view && m.sameHistory ? { ...m.view, history: history.current } : m.view;
          history.current = view?.history ?? [];
          setView(view);
          setReceivedAt(Date.now());
        } else if (m.t === 'error') {
          if (m.fatal) onLeave(m.message);
          else setNotice(m.message);
        }
      },
      status: setStatus,
      rtt: setRtt,
    });
    conn.current = c;
    return () => c.stop();
  }, [code, name]); // eslint-disable-line react-hooks/exhaustive-deps

  // Friends see which room you're in (and can join you) while you're here.
  const gameName = room ? getVariant(room.settings.variantId).name : null;
  useEffect(() => {
    if (room) setPresence(code, gameName);
  }, [code, gameName, !!room]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => setPresence(null, null), []);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 3500);
    return () => clearTimeout(t);
  }, [notice]);

  const send = useCallback((m: Parameters<RoomConnection['send']>[0]) => {
    if (!conn.current?.send(m)) setNotice('Not connected right now. Reconnecting…');
  }, []);
  const leave = useCallback(() => {
    conn.current?.send({ t: 'leave' });
    conn.current?.stop();
    onLeave();
  }, [onLeave]);

  if (!room) {
    return (
      <div className="setup online-menu">
        <h2>Room {code}</h2>
        <p className="muted">{status === 'reconnecting' ? 'Trying to reach the room server…' : 'Connecting…'}</p>
        <div className="setup-btns">
          <button className="btn" onClick={() => { conn.current?.stop(); onLeave(); }}>Back</button>
        </div>
      </div>
    );
  }
  if (!room.started || !view) return <Lobby room={room} status={status} send={send} onLeave={leave} notice={notice} />;
  return (
    <OnlineTable
      {...props}
      room={room}
      view={view}
      status={status}
      rtt={rtt}
      receivedAt={receivedAt}
      send={send}
      onLeave={leave}
      notice={notice}
    />
  );
}

function OnlineTable({
  room, view, status, rtt, receivedAt, send, onLeave, notice, ...props
}: Omit<Props, 'code' | 'initialSettings' | 'onExit'> & { room: RoomInfo; view: GameSession; status: ConnStatus; rtt: number | null; receivedAt: number; send: (m: Parameters<RoomConnection['send']>[0]) => void; onLeave: () => void; notice: string | null }) {
  const controller = useOnlineController(room, view, send);
  const online: OnlineProps = { controller, room, status, rtt, receivedAt, onLeave, notice, invite: <InviteBox code={room.code} game={inviteGame(room.settings)} myName={room.players.find((p) => p.id === room.you)?.name ?? ''} onRename={(name) => send({ t: 'rename', name })} />, onPause: (on) => send({ t: 'pause', on }), onEmote: (emote) => send({ t: 'emote', emote }), onRematch: (lobby) => send({ t: 'rematch', lobby }) };
  return (
    <GameScreen
      initial={view}
      store={props.store}
      chat={props.chat}
      onExit={onLeave}
      onNewGame={onLeave}
      chatConfig={props.chatConfig}
      onChatChange={props.onChatChange}
      profile={props.profile}
      onProfile={props.onProfile}
      online={online}
    />
  );
}

/** The same controls the game screen uses against bots, sent to the room server instead. */
function useOnlineController(room: RoomInfo, session: GameSession, send: (m: Parameters<RoomConnection['send']>[0]) => void): GameController {
  const legal = getLegalActions(session.game);
  const drawTurn = getDrawTurn(session.game);
  const isHost = room.you === room.hostId;
  const humanAct = useCallback((action: PlayerAction) => send({ t: 'act', action }), [send]);
  const humanDraw = useCallback((discard: number[]) => send({ t: 'draw', discard }), [send]);
  const deal = useCallback(() => send({ t: 'deal' }), [send]);
  const rebuy = useCallback(() => send({ t: 'rebuy' }), [send]);
  const pickNextGame = useCallback((variantId: string | null) => isHost && send({ t: 'pick-game', variantId }), [send, isHost]);
  const sendChat = useCallback(async (text: string) => send({ t: 'chat', text }), [send]);
  const updateSettings = useCallback((patch: Partial<GameSettings>) => isHost && send({ t: 'settings', patch }), [send, isHost]);
  return useMemo(
    () => ({
      session,
      legal,
      humanTurn: legal?.seat === 0,
      humanDrawTurn: drawTurn?.seat === 0 ? drawTurn : null,
      humanDraw,
      // Whoever the table is waiting on: a person on the clock, or a bot about to move.
      thinking: room.turn ? (room.turn.seat !== 0 ? room.turn.seat : null) : room.paused ? null : (drawTurn?.seat ?? legal?.seat ?? 0) || null,
      humanAct,
      deal,
      rebuy,
      pickNextGame,
      saveTo: () => {},
      sendChat,
      updateSettings,
      ratingDelta: null,
      newAchievements: [],
      clearAchievements: () => {},
    }),
    [session, room], // eslint-disable-line react-hooks/exhaustive-deps
  );
}

/** The room code, a QR code and the link, for bringing friends in. */
export function InviteBox({ code, game, myName, onRename }: { code: string; game: string | null; myName?: string; onRename?: (name: string) => void }) {
  const link = roomLink(code);
  const [copied, setCopied] = useState(false);
  const canShare = typeof navigator.share === 'function';
  return (
    <div className="invite">
      <div className="room-code" aria-label={`Room code ${code}`}>
        {code.split('').map((d, i) => (
          <span key={i}>{d}</span>
        ))}
      </div>
      <QrCode text={link} size={170} />
      <div className="invite-btns">
        {canShare && (
          <button className="btn btn-raise" onClick={() => navigator.share({ title: "Chipper's Poker Night", text: `Join my poker room: ${code}`, url: link }).catch(() => {})}>
            📤 Send invite
          </button>
        )}
        <button
          className="btn btn-call"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(link);
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            } catch {
              /* no clipboard */
            }
          }}
        >
          {copied ? '✓ Copied' : '🔗 Copy link'}
        </button>
      </div>
      <small className="muted">Friends scan the code or open the link, or tap 👥 Play with friends and type {code}.</small>
      <InviteFriendsList room={code} game={game} />
      {onRename && myName !== undefined && <NameEdit name={myName} onRename={onRename} />}
    </div>
  );
}

/** Your name at the table, changeable any time. */
function NameEdit({ name, onRename }: { name: string; onRename: (name: string) => void }) {
  const [text, setText] = useState(name);
  // What you asked for, until the room answers with your new name.
  const [asked, setAsked] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    setText(name);
    if (asked !== null) {
      setAsked(null);
      setSaved(true);
    }
  }, [name]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(false), 2500);
    return () => clearTimeout(t);
  }, [saved]);
  // No answer (e.g. the name was already yours): stop waiting after a moment.
  useEffect(() => {
    if (asked === null) return;
    const t = setTimeout(() => setAsked(null), 4000);
    return () => clearTimeout(t);
  }, [asked]);
  const changed = !!text.trim() && text.trim() !== name;
  const save = () => {
    const n = text.trim();
    if (!n || n === name) return;
    setOnlineName(n);
    syncAccountName(n);
    setSaved(false);
    setAsked(n);
    onRename(n);
  };
  return (
    <div className="field" style={{ width: '100%', textAlign: 'left' }}>
      <span>Your name at the table</span>
      <div className="lobby-name">
        <input
          value={text}
          maxLength={16}
          onChange={(e) => {
            setText(e.target.value);
            setSaved(false);
          }}
          onFocus={(e) => e.target.select()}
          onKeyDown={(e) => e.key === 'Enter' && save()}
          aria-label="Your name"
        />
        <button className={`btn ${saved ? 'btn-raise' : 'btn-call'}`} disabled={!changed || asked !== null} onClick={save}>
          {asked !== null ? 'Saving…' : saved ? 'Saved ✓' : 'Save'}
        </button>
      </div>
      {saved && asked === null && <small className="muted">Everyone at the table now sees you as {name}.</small>}
    </div>
  );
}

function Lobby({ room, status, send, onLeave, notice }: { room: RoomInfo; status: ConnStatus; send: (m: Parameters<RoomConnection['send']>[0]) => void; onLeave: () => void; notice: string | null }) {
  const isHost = room.you === room.hostId;
  const host = room.players.find((p) => p.isHost);
  const s = room.settings;
  const seats = Math.min(MAX_SEATS, Math.max(1 + s.opponents, room.players.length));
  const bots = Math.max(0, seats - room.players.length);
  return (
    <div className="setup lobby">
      <h2>Room {room.code}</h2>
      {status !== 'open' && <div className="online-error">Connection lost. Reconnecting…</div>}
      {room.started ? (
        <p>The game is on. You'll be dealt in at the start of the next hand.</p>
      ) : (
        <InviteBox code={room.code} game={inviteGame(room.settings)} />
      )}
      <NameEdit name={room.players.find((p) => p.id === room.you)?.name ?? ''} onRename={(name) => send({ t: 'rename', name })} />
      <div className="field">
        <span>At the table ({room.players.length})</span>
        <ul className="lobby-players">
          {room.players.map((p) => (
            <li key={p.id}>
              <span className={`dot ${p.connected ? 'dot-on' : ''}`} title={p.connected ? 'Connected' : 'Not connected'} />
              {p.name}
              {p.isHost && <span className="owner-tag">👑 OWNER</span>}
              {p.id === room.you && <span className="muted"> (you)</span>}
              {isHost && p.id !== room.you && (
                <button className="btn btn-small" title={`Remove ${p.name}`} onClick={() => send({ t: 'kick', playerId: p.id })}>✕</button>
              )}
            </li>
          ))}
          {!room.started && bots > 0 && <li className="muted">+ {bots} bot{bots > 1 ? 's' : ''} (a friend who joins takes a bot's seat)</li>}
        </ul>
      </div>
      <div className="field">
        <span>Game</span>
        <div>{describeSettings(s)}</div>
        <small className="muted">Time to act: {room.turnSeconds ? `${room.turnSeconds} seconds` : 'no limit'}{s.wild && s.wild !== 'none' ? ' · wild cards on' : ''}</small>
      </div>
      <Standings standings={room.standings} games={room.gamesPlayed} />
      {!isHost && (
        <p className="small muted">
          {s.play === 'ranked'
            ? '🏆 Ranked room: Real table mode for everyone, and every hand counts toward your ranked week and skill rating.'
            : '🎲 Casual room: just for fun. Hands show on the casual board but don\'t touch your ranked skill or tier.'}
        </p>
      )}
      {isHost && !room.started && (
        <div className="field">
          <span>Room</span>
          <div className="choice">
            <button className={s.play !== 'ranked' ? 'on' : ''} onClick={() => send({ t: 'settings', patch: { play: 'casual' } })}>🎲 Casual</button>
            <button className={s.play === 'ranked' ? 'on' : ''} onClick={() => send({ t: 'settings', patch: { play: 'ranked' } })}>🏆 Ranked</button>
          </div>
          <small className="muted">
            {s.play === 'ranked'
              ? 'Ranked: classic games at $5/$10 with $1,000 each, Real table mode for everyone (no coach, hints or undo). Every hand counts toward the ranked board and skill ratings.'
              : 'Casual: any game, stakes, wild cards and the coach. Just for fun: no effect on your ranked skill or tier.'}
          </small>
          <span>Game type</span>
          <div className="choice">
            <button className={s.mode === 'cash' ? 'on' : ''} onClick={() => send({ t: 'settings', patch: { mode: 'cash' } })}>Cash game</button>
            <button className={s.mode === 'tournament' ? 'on' : ''} disabled={s.play === 'ranked'} title={s.play === 'ranked' ? 'Ranked rooms are cash games' : undefined} onClick={() => send({ t: 'settings', patch: { mode: 'tournament' } })}>Sit &amp; Go</button>
          </div>
          <small className="muted">
            {s.mode === 'tournament'
              ? 'Sit & Go: everyone starts with the same chips, blinds go up, no rebuys. Last one with chips wins. Friends who arrive late join the next game.'
              : 'Cash game: blinds stay the same, rebuy when you run out, come and go any time.'}
          </small>
          <span>Seats</span>
          <div className="choice">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <button key={n} className={s.opponents === n ? 'on' : ''} onClick={() => send({ t: 'settings', patch: { opponents: n } })}>
                {n + 1}
              </button>
            ))}
          </div>
          <span>Time to act</span>
          <div className="choice">
            {TURN_CHOICES.map((t) => (
              <button key={t} className={room.turnSeconds === t ? 'on' : ''} onClick={() => send({ t: 'settings', patch: {}, turnSeconds: t })}>
                {t ? `${t}s` : 'No limit'}
              </button>
            ))}
          </div>
        </div>
      )}
      {notice && <div className="online-error">{notice}</div>}
      <div className="setup-btns">
        <button className="btn btn-fold" onClick={onLeave}>Leave</button>
        {isHost && !room.started ? (
          <button className="btn btn-raise btn-big" onClick={() => send({ t: 'start' })}>
            Start game
          </button>
        ) : !room.started ? (
          <span className="muted">Waiting for {host?.name ?? 'the room owner'} (room owner) to start…</span>
        ) : null}
      </div>
    </div>
  );
}

/** The game named in a friend's invite, e.g. "🏆 Ranked Texas Hold'em". */
function inviteGame(s: GameSettings): string {
  return `${s.play === 'ranked' ? '🏆 Ranked ' : ''}${getVariant(s.variantId).name}`;
}
