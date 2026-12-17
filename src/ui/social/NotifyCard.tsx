/**
 * 🔔 Phone notifications: turn on pings for a friend's invite or a friend
 * sitting down at a table, which arrive even with the game closed.
 */
import { useState } from 'react';
import type { PushPrefs } from '../../online/social';
import { disablePush, enablePush, loadPushPrefs, pushSupport } from './socialClient';

export function NotifyCard() {
  const [prefs, setPrefs] = useState<PushPrefs | null>(() => loadPushPrefs());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const support = pushSupport();

  const turnOn = async (next: PushPrefs) => {
    setBusy(true);
    setError(null);
    try {
      await enablePush(next);
      setPrefs(next);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const turnOff = async () => {
    setBusy(true);
    setError(null);
    await disablePush().catch(() => {});
    setPrefs(null);
    setBusy(false);
  };

  return (
    <section className="friends-card">
      <h3>🔔 Notifications</h3>
      {support === 'none' ? (
        <p className="muted">This browser can't show notifications from the game.</p>
      ) : support === 'ios-home' ? (
        <p className="muted">On iPhone and iPad, notifications only work from the Home Screen app: tap Share, then Add to Home Screen, open Poker Night from there and turn them on here.</p>
      ) : support === 'blocked' ? (
        <p className="muted">Notifications are blocked for this game. Allow them in your browser's site settings (or your phone's settings), then come back here.</p>
      ) : prefs ? (
        <>
          <p className="muted">On for this device. You get a ping when the game isn't open in front of you.</p>
          <label className="field field-check">
            <input type="checkbox" checked={prefs.invites} disabled={busy} onChange={(e) => turnOn({ ...prefs, invites: e.target.checked })} />
            <span>A friend invites me to their table</span>
          </label>
          <label className="field field-check">
            <input type="checkbox" checked={prefs.sits} disabled={busy} onChange={(e) => turnOn({ ...prefs, sits: e.target.checked })} />
            <span>A friend sits down at an online table</span>
          </label>
          <div className="invite-btns">
            <button className="btn btn-small" disabled={busy} onClick={turnOff}>Turn off on this device</button>
          </div>
        </>
      ) : (
        <>
          <p className="muted">Get a ping on this device when a friend invites you or sits down at a table, even with the game closed.</p>
          <div className="invite-btns">
            <button className="btn btn-raise" disabled={busy} onClick={() => turnOn({ invites: true, sits: true })}>{busy ? 'Turning on…' : 'Turn on notifications'}</button>
          </div>
        </>
      )}
      {error && <div className="online-error">{error}</div>}
    </section>
  );
}
