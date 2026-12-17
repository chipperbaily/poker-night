/**
 * 👫 Friends: your friend code and link, adding friends, who's online and
 * where (with Join), this week's friends leaderboard, and your account
 * (name, Google/email sign-in, moving to another device).
 */
import { useEffect, useState } from 'react';
import { ALL_POKER, BLACKJACK, LeaderboardResponse, LINK_CODE_RE, normalizeFriendCode } from '../../online/social';
import { QrCode } from '../components/ShareDialog';
import { useEscape } from '../components/useEscape';
import {
  addFriend,
  answerInvite,
  boardName,
  ensureAccount,
  friendLink,
  leaderboard,
  makeLinkCode,
  redeemLinkCode,
  refresh,
  removeFriend,
  rename,
  signOut,
  socialAvailable,
  useSocial,
} from './socialClient';
import { RankedBoard } from './RankedBoard';
import { sendPasswordReset, signInAvailable, signInWithEmail, signInWithGoogle } from './firebase';

type Tab = 'friends' | 'ranked' | 'board' | 'account';

interface Props {
  onBack: () => void;
  /** Open a room (a friend's table, or an invite). */
  onJoinRoom: (code: string) => void;
  /** A friend code from a ?friend= link, to add. */
  addCode?: string | null;
}

export function FriendsScreen({ onBack, onJoinRoom, addCode }: Props) {
  const s = useSocial();
  const [tab, setTab] = useState<Tab>('friends');
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(true);
  useEscape(onBack);

  useEffect(() => {
    if (!socialAvailable()) return setStarting(false);
    ensureAccount()
      .catch((e) => setError(e.message))
      .finally(() => setStarting(false));
  }, []);
  // While this screen is open, check in more often, so a friend who just added you
  // (or an invite) shows up within seconds instead of at the next 30-second check-in.
  useEffect(() => {
    if (!socialAvailable()) return;
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') void refresh().catch(() => {});
    }, 5000);
    return () => clearInterval(t);
  }, []);

  if (!socialAvailable()) {
    return (
      <div className="setup">
        <h2>👫 Friends</h2>
        <p className="muted">Friends need the online server, which isn't switched on in this copy of the game.</p>
        <div className="setup-btns"><button className="btn" onClick={onBack}>Back</button></div>
      </div>
    );
  }

  return (
    <div className="setup friends-screen">
      <div className="friends-head">
        <button className="btn btn-small" onClick={onBack}>← Back</button>
        <h2>👫 Friends</h2>
      </div>
      <div className="tabs friends-tabs">
        <button className={tab === 'friends' ? 'on' : ''} onClick={() => setTab('friends')}>Friends{s.friends.some((f) => f.online) && <span className="tab-online" title="Friends online now"> · {s.friends.filter((f) => f.online).length}<span className="presence on" /></span>}</button>
        <button className={tab === 'ranked' ? 'on' : ''} onClick={() => setTab('ranked')}>🏆 Ranked</button>
        <button className={tab === 'board' ? 'on' : ''} onClick={() => setTab('board')}>🎲 Casual</button>
        <button className={tab === 'account' ? 'on' : ''} onClick={() => setTab('account')}>Account</button>
      </div>
      {error && <div className="online-error">{error}</div>}
      {s.offline && <div className="online-error">Can't reach the server right now. Trying again…</div>}
      {starting && !s.account ? (
        <p className="muted">Setting up…</p>
      ) : !s.account ? null : tab === 'friends' ? (
        <FriendsTab addCode={addCode ?? null} onJoinRoom={onJoinRoom} />
      ) : tab === 'ranked' ? (
        <RankedBoard />
      ) : tab === 'board' ? (
        <BoardTab />
      ) : (
        <AccountTab />
      )}
    </div>
  );
}

function FriendsTab({ addCode, onJoinRoom }: { addCode: string | null; onJoinRoom: (code: string) => void }) {
  const s = useSocial();
  const me = s.account!;
  const [code, setCode] = useState(addCode ?? '');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const link = friendLink(me.code);
  const canShare = typeof navigator.share === 'function';

  const add = async (raw = code) => {
    const c = normalizeFriendCode(raw);
    if (!c) return setMsg({ ok: false, text: 'Friend codes are 5 digits, like 12345.' });
    setBusy(true);
    setMsg(null);
    try {
      const f = await addFriend(c);
      setMsg({ ok: true, text: `✓ You and ${f.name} are friends now.` });
      setCode('');
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  // A friend's link adds them straight away (once).
  useEffect(() => {
    if (addCode && normalizeFriendCode(addCode) !== me.code) void add(addCode);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      {s.invites.length > 0 && (
        <section className="friends-card">
          <h3>Invites</h3>
          {s.invites.map((i) => (
            <div key={i.id} className="friend-row">
              <span className="friend-name">📨 <b>{i.from.name}</b> <span className="muted">invites you to {i.game ?? 'a table'} · room {i.room}</span></span>
              <button className="btn btn-raise btn-small" onClick={() => { void answerInvite(i.id); onJoinRoom(i.room); }}>Join</button>
              <button className="btn btn-small" onClick={() => void answerInvite(i.id)} aria-label="Turn down">✕</button>
            </div>
          ))}
        </section>
      )}

      <section className="friends-card">
        <h3>Your friend code</h3>
        <div className="friend-code">{me.code}</div>
        <div className="invite-btns">
          {canShare && (
            <button className="btn btn-raise" onClick={() => navigator.share({ title: "Chipper's Poker Night", text: `Add me as a friend on Chipper's Poker Night: ${me.code}`, url: link }).catch(() => {})}>
              📤 Send my code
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
          <button className="btn btn-call" onClick={() => setQr(!qr)}>{qr ? 'Hide QR' : '▦ QR code'}</button>
        </div>
        {qr && <div className="friend-qr"><QrCode text={link} size={170} /></div>}
        <small className="muted">Friends open your link or type your code below. You both see each other straight away.</small>
      </section>

      <section className="friends-card">
        <h3>Add a friend</h3>
        <div className="join-row">
          <input className="friend-code-input" value={code} inputMode="numeric" maxLength={5} placeholder="12345" onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => e.key === 'Enter' && add()} aria-label="Friend code" autoComplete="off" />
          <button className="btn btn-raise" disabled={busy || !code.trim()} onClick={() => add()}>{busy ? 'Adding…' : 'Add'}</button>
        </div>
        {msg && <div className={msg.ok ? 'friends-ok' : 'online-error'}>{msg.text}</div>}
      </section>

      <section className="friends-card">
        <h3>Friends {s.friends.length > 0 && <span className="muted">({s.friends.length})</span>}</h3>
        {s.friends.length === 0 && <p className="muted">No friends yet. Send your code to someone you play with.</p>}
        {s.friends.map((f) => (
          <div key={f.id} className="friend-row">
            <span className={`presence ${f.online ? 'on' : ''}`} aria-label={f.online ? 'Online' : 'Offline'} />
            <span className="friend-name">
              <b>{f.name}</b>
              {f.rating !== null && <span className="muted small"> ⭐ {f.rating}</span>}
              <span className="muted small friend-where">{f.room ? ` · at a table: ${f.game ?? 'room'} ${f.room}` : f.online ? ' · online' : ' · offline'}</span>
            </span>
            {f.room && <button className="btn btn-raise btn-small" onClick={() => onJoinRoom(f.room!)}>Join</button>}
            {confirmRemove === f.id ? (
              <>
                <button className="btn btn-fold btn-small" onClick={() => { void removeFriend(f.id); setConfirmRemove(null); }}>Remove</button>
                <button className="btn btn-small" onClick={() => setConfirmRemove(null)}>Keep</button>
              </>
            ) : (
              <button className="btn btn-small friend-x" onClick={() => setConfirmRemove(f.id)} aria-label={`Remove ${f.name}`} title="Remove friend">✕</button>
            )}
          </div>
        ))}
      </section>
    </>
  );
}

const fmtUnits = (board: string, u: number) => {
  const sign = u > 0 ? '+' : u < 0 ? '−' : '';
  const a = Math.abs(u);
  return board === BLACKJACK ? `${sign}$${Math.round(a).toLocaleString()}` : `${sign}${a % 1 ? a.toFixed(1) : a} BB`;
};

function untilReset(ms: number): string {
  const left = ms - Date.now();
  if (left <= 0) return 'soon';
  const d = Math.floor(left / 86400000);
  const h = Math.floor((left % 86400000) / 3600000);
  const when = new Date(ms).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  return `${d ? `${d}d ` : ''}${h}h (${when})`;
}

function BoardTab() {
  const { friends } = useSocial();
  const [board, setBoard] = useState(ALL_POKER);
  const [last, setLast] = useState(false);
  const [data, setData] = useState<LeaderboardResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setError(null);
    leaderboard(board, last)
      .then((d) => live && setData(d))
      .catch((e) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [board, last]);
  const boards = [ALL_POKER, ...(data?.boards ?? []).filter((b) => b !== ALL_POKER && b !== BLACKJACK).sort(), BLACKJACK];
  if (!boards.includes(board)) boards.push(board);
  const medal = ['🥇', '🥈', '🥉'];
  // Casual is for fun: rank by winnings, by hands played or by the biggest single pot.
  const [sortBy, setSortBy] = useState<'units' | 'hands' | 'best'>('units');
  const rows = data ? [...data.rows].sort((x, y) => y[sortBy] - x[sortBy] || y.units - x.units) : [];
  return (
    <section className="friends-card">
      <p className="small muted">🎲 Casual: every game, fun variations and wild cards, coach on or off. Just for fun: it doesn't touch your ranked skill or tier. Ranked hands are on the 🏆 Ranked board.</p>
      <div className="board-picks">
        {boards.map((b) => (
          <button key={b} className={`chip-btn ${b === board ? 'on' : ''}`} onClick={() => setBoard(b)}>{boardName(b)}</button>
        ))}
      </div>
      <div className="board-picks">
        <button className={`chip-btn ${!last ? 'on' : ''}`} onClick={() => setLast(false)}>This week</button>
        <button className={`chip-btn ${last ? 'on' : ''}`} onClick={() => setLast(true)}>Last week</button>
      </div>
      <div className="board-picks">
        {([['units', 'Most won'], ['hands', 'Most hands'], ['best', 'Biggest pot']] as const).map(([k, label]) => (
          <button key={k} className={`chip-btn ${sortBy === k ? 'on' : ''}`} onClick={() => setSortBy(k)}>{label}</button>
        ))}
      </div>
      {error && <div className="online-error">{error}</div>}
      {data && (
        <>
          <table className="lb-table">
            <thead>
              <tr><th></th><th>Player</th><th>{board === BLACKJACK ? 'Won' : 'Won (big blinds)'}</th><th>Hands</th><th>Best hand</th></tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.id} className={r.me ? 'me' : ''}>
                  <td>{r.hands ? medal[i] ?? i + 1 : ''}</td>
                  <td>{r.name}{r.me ? ' (you)' : ''}</td>
                  <td className={r.units > 0 ? 'pos' : r.units < 0 ? 'neg' : ''}>{fmtUnits(board, r.units)}</td>
                  <td>{r.hands}</td>
                  <td>{r.best > 0 ? fmtUnits(board, r.best) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {data.rows.length < 2 && (
            <p className="muted">
              {friends.length ? `Your friends show up here once they play ${board === BLACKJACK ? 'blackjack' : board === ALL_POKER ? 'a hand' : boardName(board)} ${last ? 'that' : 'this'} week.` : 'Add friends in the Friends tab to see how you stack up.'}
            </p>
          )}
          {!last && data.lastWinner && <p className="small">👑 Last week's winner: <b>{data.lastWinner.name}</b> ({fmtUnits(board, data.lastWinner.units)})</p>}
          <small className="muted">
            {last ? 'Last week, Monday to Sunday.' : `Resets in ${untilReset(data.weekEnds)}.`} Poker counts big blinds won, so every stake counts the same; blackjack counts dollars. Hands against bots and in rooms both count.
          </small>
        </>
      )}
    </section>
  );
}

function AccountTab() {
  const s = useSocial();
  const me = s.account!;
  const [name, setName] = useState(me.name);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [link, setLink] = useState<{ code: string; expires: number } | null>(null);
  const [redeem, setRedeem] = useState('');
  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      await fn();
      if (done) setNote(done);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => setName(me.name), [me.name]);
  useEffect(() => {
    if (!link) return;
    const t = setTimeout(() => setLink(null), link.expires - Date.now());
    return () => clearTimeout(t);
  }, [link]);

  return (
    <>
      {error && <div className="online-error">{error}</div>}
      {note && <div className="friends-ok">{note}</div>}
      <section className="friends-card">
        <h3>Your name</h3>
        <div className="join-row">
          <input value={name} maxLength={16} onChange={(e) => { setName(e.target.value); setSaved(false); }} aria-label="Your name for friends" />
          <button className="btn btn-call" disabled={busy || !name.trim() || name.trim() === me.name} onClick={() => run(async () => { await rename(name.trim()); setSaved(true); })}>{saved ? 'Saved ✓' : 'Save'}</button>
        </div>
      </section>

      <section className="friends-card">
        <h3>Sign in</h3>
        {me.email ? (
          <>
            <p>Signed in as <b>{me.email}</b>. Sign in with the same account on your other devices to take your friends and scores along.</p>
            <button className="btn" disabled={busy} onClick={() => run(signOut)}>Sign out on this device</button>
          </>
        ) : signInAvailable() ? (
          <>
            <p className="muted">You're a guest on this device. Sign in to keep your friends and scores, and to use them on your phone too.</p>
            <button className="btn btn-raise" disabled={busy} onClick={() => run(signInWithGoogle, '✓ Signed in.')}>Sign in with Google</button>
            <div className="email-signin">
              <input type="email" value={email} placeholder="Email" autoComplete="email" onChange={(e) => setEmail(e.target.value)} />
              <input type="password" value={password} placeholder="Password" autoComplete="current-password" onChange={(e) => setPassword(e.target.value)} />
              <div className="invite-btns">
                <button className="btn btn-call" disabled={busy || !email || !password} onClick={() => run(() => signInWithEmail(email, password, false), '✓ Signed in.')}>Sign in</button>
                <button className="btn btn-call" disabled={busy || !email || !password} onClick={() => run(() => signInWithEmail(email, password, true), '✓ Account made and signed in.')}>Create account</button>
                <button className="btn btn-small" disabled={busy || !email} onClick={() => run(() => sendPasswordReset(email), `If ${email} has an account, a reset link is on its way.`)}>Forgot password</button>
              </div>
            </div>
          </>
        ) : (
          <p className="muted">You're a guest on this device. Google and email sign-in are coming soon; until then, use a code below to bring this account to another device.</p>
        )}
      </section>

      <section className="friends-card">
        <h3>Use on another device</h3>
        {link ? (
          <p>On your other device, open 👫 Friends → Account and type <b className="link-code">{link.code}</b>. It works once, for 10 minutes.</p>
        ) : (
          <button className="btn btn-call" disabled={busy} onClick={() => run(async () => setLink(await makeLinkCode()))}>Get a code for another device</button>
        )}
        <div className="join-row">
          <input value={redeem} inputMode="numeric" maxLength={6} placeholder="Code from your other device" onChange={(e) => setRedeem(e.target.value.replace(/\D/g, ''))} aria-label="Code from your other device" />
          <button className="btn btn-call" disabled={busy || !LINK_CODE_RE.test(redeem)} onClick={() => run(async () => { await redeemLinkCode(redeem); setRedeem(''); }, '✓ This device now uses that account.')}>Use code</button>
        </div>
        <small className="muted">Using a code moves this device to that account; any friends and scores from here come along.</small>
      </section>
    </>
  );
}
