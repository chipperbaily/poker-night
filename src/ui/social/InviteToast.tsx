/**
 * A friend's invite to their room pops up on any screen: Join or Not now.
 * Also: Invite friends to the room you're in (used in the room's invite box).
 */
import { useEffect, useState } from 'react';
import { answerInvite, inviteFriends, useSocial } from './socialClient';

export function InviteToast({ currentRoom, onJoin }: { currentRoom: string | null; onJoin: (room: string) => void }) {
  const { invites } = useSocial();
  const inv = invites.find((i) => i.room !== currentRoom);
  // After a few seconds it folds into a small pill, so it never sits over the cards for long.
  const [folded, setFolded] = useState<string | null>(null);
  useEffect(() => {
    if (!inv || folded === inv.id) return;
    const t = setTimeout(() => setFolded(inv.id), 12000);
    return () => clearTimeout(t);
  }, [inv?.id, folded]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!inv) return null;
  if (folded === inv.id)
    return (
      <button className="invite-pill" onClick={() => setFolded(null)} aria-label={`Invite from ${inv.from.name}`}>
        📨 {inv.from.name}
      </button>
    );
  return (
    <div className="invite-toast" role="alert">
      <span>
        📨 <b>{inv.from.name}</b> invites you to {inv.game ?? 'a table'}
        <span className="muted"> · room {inv.room}</span>
      </span>
      <span className="invite-toast-btns">
        <button className="btn btn-raise btn-small" onClick={() => { void answerInvite(inv.id); onJoin(inv.room); }}>Join</button>
        <button className="btn btn-small" onClick={() => void answerInvite(inv.id)}>Not now</button>
      </span>
    </div>
  );
}

/** Your friends, with an Invite button each, for the room you're in. */
export function InviteFriendsList({ room, game }: { room: string; game: string | null }) {
  const s = useSocial();
  const [sent, setSent] = useState<Record<string, 'sending' | 'sent' | 'failed'>>({});
  if (!s.account) return <small className="muted">Add friends in 👫 Friends on the home screen to invite them here with one tap.</small>;
  const here = s.friends.filter((f) => f.room !== room);
  if (!here.length) return <small className="muted">{s.friends.length ? 'All your friends are already here.' : 'No friends yet: add some in 👫 Friends on the home screen.'}</small>;
  const send = async (ids: string[]) => {
    setSent((x) => ({ ...x, ...Object.fromEntries(ids.map((id) => [id, 'sending' as const])) }));
    try {
      await inviteFriends(ids, room, game);
      setSent((x) => ({ ...x, ...Object.fromEntries(ids.map((id) => [id, 'sent' as const])) }));
    } catch {
      setSent((x) => ({ ...x, ...Object.fromEntries(ids.map((id) => [id, 'failed' as const])) }));
    }
  };
  const online = here.filter((f) => f.online);
  return (
    <div className="invite-friends">
      <div className="invite-friends-head">
        <b>Invite friends</b>
        {online.length > 1 && <button className="btn btn-small btn-call" onClick={() => send(online.map((f) => f.id))}>Invite everyone online</button>}
      </div>
      {here.map((f) => (
        <div key={f.id} className="friend-row">
          <span className={`presence ${f.online ? 'on' : ''}`} />
          <span className="friend-name">{f.name}<span className="muted small">{f.room ? ' · at another table' : f.online ? ' · online' : ' · offline'}</span></span>
          <button className="btn btn-small btn-raise" disabled={!!sent[f.id] && sent[f.id] !== 'failed'} onClick={() => send([f.id])}>
            {sent[f.id] === 'sent' ? '✓ Invited' : sent[f.id] === 'sending' ? '…' : sent[f.id] === 'failed' ? 'Retry' : 'Invite'}
          </button>
        </div>
      ))}
      <small className="muted">Offline friends see the invite when they next open the game (for 30 minutes).</small>
    </div>
  );
}
