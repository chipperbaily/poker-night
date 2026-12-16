/** Online extras: quick emotes and the room's standings. */
import { useEffect, useState } from 'react';
import { EMOTES, RoomInfo, Standing } from '../../online/protocol';
import { money } from '../describe';

const EMOTE_SHOW_MS = 3500;

/** Emotes still showing, by seat. Re-renders as they expire. */
export function useEmotes(room: RoomInfo | undefined, receivedAt: number): Record<number, string> {
  const [now, setNow] = useState(Date.now());
  const live = (room?.emotes ?? []).filter((e) => e.msAgo + (now - receivedAt) < EMOTE_SHOW_MS);
  useEffect(() => {
    if (!live.length) return;
    const t = setTimeout(() => setNow(Date.now()), 400);
    return () => clearTimeout(t);
  });
  useEffect(() => setNow(Date.now()), [receivedAt]);
  return Object.fromEntries(live.map((e) => [e.seat, e.emote]));
}

/** A small button on the table that opens a row of quick reactions. */
export function EmoteButton({ onEmote }: { onEmote: (e: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="emote-wrap">
      <button className={`btn btn-small emote-btn ${open ? 'btn-on' : ''}`} onClick={() => setOpen(!open)} title="Send a quick reaction to the table" aria-expanded={open}>
        😀
      </button>
      {open && (
        <div className="emote-pick" role="menu">
          {EMOTES.map((e) => (
            <button
              key={e}
              className="btn btn-small"
              role="menuitem"
              onClick={() => {
                onEmote(e);
                setOpen(false);
              }}
            >
              {e}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** How everyone has done in this room's finished games. */
export function Standings({ standings, games, title = "Tonight's standings" }: { standings: Standing[]; games: number; title?: string }) {
  if (!standings.length) return null;
  return (
    <div className="standings">
      <div className="standings-head">
        🏆 {title} <span className="muted">· {games} game{games === 1 ? '' : 's'}</span>
      </div>
      <table>
        <thead>
          <tr>
            <th />
            <th>Player</th>
            <th>Wins</th>
            <th>Games</th>
            <th>Chips</th>
          </tr>
        </thead>
        <tbody>
          {standings.map((s, i) => (
            <tr key={s.name}>
              <td>{i === 0 && s.wins > 0 ? '👑' : i + 1}</td>
              <td>{s.name}</td>
              <td>{s.wins}</td>
              <td>{s.games}</td>
              <td className={s.net > 0 ? 'pos' : s.net < 0 ? 'neg' : ''}>
                {s.net > 0 ? '+' : s.net < 0 ? '−' : ''}
                {money(Math.abs(s.net))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
