import { useEscape } from './useEscape';
import { Fragment, useEffect, useRef, useState } from 'react';
import { GameSession, HUMAN_SEAT } from '../../session';
import { describeEvent, money, youify } from '../describe';
import { CardView } from './CardView';

type Tab = 'log' | 'history' | 'chat';

interface Props {
  session: GameSession;
  chatEnabled: boolean;
  onSendChat: (text: string) => void;
  onReplay: (handNumber: number) => void;
}

export function SidePanel({ session, chatEnabled, onSendChat, onReplay }: Props) {
  const [tab, setTab] = useState<Tab>('log');
  // On phones the panel starts folded away; tapping a tab opens it, tapping the open tab closes it.
  const [collapsed, setCollapsed] = useState(() => window.innerWidth < 900);
  // On a phone the open panel covers the table: Escape folds it back down.
  useEscape(() => setCollapsed(true), !collapsed && window.innerWidth < 900);
  const pick = (t: Tab) => {
    if (t === tab) setCollapsed((c) => !c);
    else {
      setTab(t);
      setCollapsed(false);
    }
  };
  // Phones: tap anywhere else, or swipe the tab bar down, to fold the panel away again.
  const asideRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (collapsed) return;
    const away = (e: PointerEvent) => {
      if (window.innerWidth >= 900) return;
      if (asideRef.current && !asideRef.current.contains(e.target as Node)) setCollapsed(true);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [collapsed]);
  const swipeY = useRef<number | null>(null);
  const onTouchStart = (e: React.TouchEvent) => { swipeY.current = e.touches[0].clientY; };
  const onTouchEnd = (e: React.TouchEvent) => {
    if (swipeY.current === null) return;
    const dy = e.changedTouches[0].clientY - swipeY.current;
    swipeY.current = null;
    if (dy > 40) setCollapsed(true);
    else if (dy < -40) setCollapsed(false);
  };
  return (
    <aside ref={asideRef} className={`side-panel ${collapsed ? 'collapsed' : ''}`}>
      <div className="tabs" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        <button className={tab === 'log' ? 'on' : ''} onClick={() => pick('log')}>This hand</button>
        <button className={tab === 'history' ? 'on' : ''} onClick={() => pick('history')}>History</button>
        <button className={tab === 'chat' ? 'on' : ''} onClick={() => pick('chat')}>
          Chat{session.chat.length ? ` (${session.chat.length})` : ''}
        </button>
        <button className="tabs-toggle" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? 'Open the panel' : 'Close the panel'} title={collapsed ? 'Open' : 'Close'}>
          {collapsed ? '▴' : '▾'}
        </button>
      </div>
      {tab === 'log' && <HandLog session={session} />}
      {tab === 'history' && <History session={session} onReplay={onReplay} />}
      {tab === 'chat' && <Chat session={session} enabled={chatEnabled} onSend={onSendChat} />}
    </aside>
  );
}

function useAutoScroll(dep: unknown) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollTo({ top: ref.current.scrollHeight, behavior: 'smooth' });
  }, [dep]);
  return ref;
}

function HandLog({ session }: { session: GameSession }) {
  const events = session.game.hand?.events ?? [];
  const ref = useAutoScroll(events.length);
  return (
    <div className="panel-body" ref={ref}>
      {events.length === 0 && <div className="muted">Deal a hand to start.</div>}
      {events.map((e, i) => {
        const raw = describeEvent(e, session.game.seats);
        const text = raw && youify(raw);
        if (!text) return null;
        const mine = 'seat' in e && e.seat === HUMAN_SEAT;
        return (
          <div key={i} className={`log-line log-${e.kind} ${mine ? 'log-mine' : ''}`}>
            {text}
          </div>
        );
      })}
    </div>
  );
}

function History({ session, onReplay }: { session: GameSession; onReplay: (n: number) => void }) {
  const [open, setOpen] = useState<number | null>(null);
  const hands = [...session.history].reverse();
  return (
    <div className="panel-body">
      {hands.length === 0 && <div className="muted">No hands played yet.</div>}
      {hands.map((h) => {
        const me = h.players.find((p) => p.seat === HUMAN_SEAT);
        const isOpen = open === h.number;
        const misses = (h.decisions ?? []).filter((d) => d.verdict === 'mistake').length;
        return (
          <div key={h.number} className="hist">
            <button className="hist-head" onClick={() => setOpen(isOpen ? null : h.number)}>
              <span>#{h.number}</span>
              <span className="hist-sum">{youify(h.summary[0] ?? '')}</span>
              {misses > 0 && <span className="v-mistake" title="Decisions the coach would play differently">✗{misses}</span>}
              {me && me.net !== 0 && <span className={me.net > 0 ? 'pos' : 'neg'}>{me.net > 0 ? '+' : '−'}{money(Math.abs(me.net))}</span>}
            </button>
            {isOpen && (
              <div className="hist-body">
                <button className="btn btn-small" onClick={() => onReplay(h.number)}>🎬 Replay with coach tips</button>
                <div className="hist-row">
                  Board:{' '}
                  {h.board.length ? h.board.map((c, i) => <CardView key={i} card={c} size="sm" />) : <span className="muted">none</span>}
                  <span className="muted"> · blinds {h.blinds}</span>
                </div>
                {h.players.filter((p) => p.holeCards.length).map((p) => (
                  <div key={p.seat} className="hist-row">
                    {p.name}: {p.holeCards.map((c, i) => <CardView key={i} card={c} size="sm" />)}
                  </div>
                ))}
                {h.summary.map((s, i) => <div key={i} className="hist-line"><strong>{youify(s)}</strong></div>)}
                {h.explanations.map((s, i) => <div key={i} className="hist-line">{youify(s)}</div>)}
                <details>
                  <summary>All actions</summary>
                  {h.events.map((e, i) => {
                    const t = describeEvent(e, session.game.seats);
                    return t ? <div key={i} className="log-line">{youify(t)}</div> : null;
                  })}
                </details>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Chat({ session, enabled, onSend }: { session: GameSession; enabled: boolean; onSend: (t: string) => void }) {
  const [text, setText] = useState('');
  const ref = useAutoScroll(session.chat.length);
  return (
    <>
      <div className="panel-body" ref={ref}>
        {!enabled && (
          <div className="muted">
            Bot table talk is off. Add a Claude API key in Settings to let the bots chat. You can still type notes here.
          </div>
        )}
        {session.chat.map((c, i) => (
          <Fragment key={i}>
            {c.hand && c.hand !== session.chat[i - 1]?.hand && <div className="chat-hand">Hand #{c.hand}</div>}
            <div className={`chat-line ${c.seat === null ? 'chat-dealer' : c.seat === HUMAN_SEAT ? 'chat-me' : ''}`}>
              <strong>{c.speaker}:</strong> {c.text}
            </div>
          </Fragment>
        ))}
      </div>
      <form
        className="chat-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) onSend(text.trim());
          setText('');
        }}
      >
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Say something to the table…" maxLength={200} />
        <button className="btn btn-small" type="submit">Send</button>
      </form>
    </>
  );
}
