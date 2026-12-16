/**
 * The game's side of an online room: finds the room server, creates rooms,
 * and keeps one WebSocket open (reconnecting by itself after a drop, e.g.
 * when a phone sleeps or changes network).
 */
import type { GameSettings } from '../../session';
import { ClientMsg, CreateRoomRequest, RoomSummary, ServerMsg } from '../../online/protocol';

/**
 * The room server on Cloudflare. Filled in once it has been deployed (see
 * worker/README.md); a build can also set VITE_ROOM_SERVER.
 */
export const DEPLOYED_ROOM_SERVER = 'https://poker-night-rooms.micahbennett.workers.dev';

const isLocal = (host: string) => host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || /^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(host);

/** Where the room server is, or null if online play isn't set up in this build. */
export function roomServer(): string | null {
  const env = import.meta.env.VITE_ROOM_SERVER as string | undefined;
  if (env) return env.replace(/\/$/, '');
  const override = localStorage.getItem('holdem.roomServer');
  if (override) return override.replace(/\/$/, '');
  // `npm run dev` next to `npm run rooms`: the local room server on port 8787.
  if (import.meta.env.DEV && isLocal(location.hostname)) return `http://${location.hostname}:8787`;
  return DEPLOYED_ROOM_SERVER || null;
}

const wsUrl = (base: string, code: string) => `${base.replace(/^http/, 'ws')}/rooms/${code}/ws`;

// ---- Your name and your seat tokens, kept in this browser.

const NAME_KEY = 'holdem.online.name';
const TOKENS_KEY = 'holdem.online.tokens';

const NICK_A = ['Lucky', 'Sly', 'Dapper', 'Cool', 'Wild', 'Steady', 'Sneaky', 'Bold', 'Quiet', 'Slick', 'Happy', 'Sharp'];
const NICK_B = ['Ace', 'King', 'Queen', 'Jack', 'Shark', 'Fox', 'Bluffer', 'Dealer', 'River', 'Joker', 'Chip', 'Flush'];

/** A fun table name for someone who hasn't picked one, e.g. "Lucky Fox". */
export function randomNickname(random: () => number = Math.random): string {
  return `${NICK_A[Math.floor(random() * NICK_A.length)]} ${NICK_B[Math.floor(random() * NICK_B.length)]}`;
}

export const hasOnlineName = () => !!localStorage.getItem(NAME_KEY)?.trim();

/** Your name for online rooms: the last one you used, your name at home, or a nickname. Never empty. */
export function getOnlineName(): string {
  const saved = localStorage.getItem(NAME_KEY)?.trim();
  if (saved) return saved;
  let home = '';
  try {
    home = (JSON.parse(localStorage.getItem('holdem.lastSettings') ?? '{}').playerName ?? '').trim();
  } catch {
    /* no earlier games */
  }
  const name = home && home !== 'You' ? home : randomNickname();
  localStorage.setItem(NAME_KEY, name);
  return name;
}
export const setOnlineName = (n: string) => n.trim() && localStorage.setItem(NAME_KEY, n.trim());

function newToken(): string {
  const a = new Uint8Array(16);
  crypto.getRandomValues(a);
  return [...a].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** This browser's secret for a room, so a reload or a dropped connection gets the same seat back. */
export function tokenFor(code: string): string {
  let all: Record<string, string> = {};
  try {
    all = JSON.parse(localStorage.getItem(TOKENS_KEY) ?? '{}');
  } catch {
    /* start again */
  }
  if (!all[code]) {
    all[code] = newToken();
    // Keep only recent rooms.
    const keys = Object.keys(all);
    for (const k of keys.slice(0, Math.max(0, keys.length - 20))) delete all[k];
    localStorage.setItem(TOKENS_KEY, JSON.stringify(all));
  }
  return all[code];
}

export function forgetRoom(code: string) {
  try {
    const all = JSON.parse(localStorage.getItem(TOKENS_KEY) ?? '{}');
    delete all[code];
    localStorage.setItem(TOKENS_KEY, JSON.stringify(all));
  } catch {
    /* nothing to forget */
  }
}

// ---- The room link (?room=12345), for sharing and QR codes.

export function roomLink(code: string): string {
  return `${location.origin}${location.pathname}?room=${code}`;
}

export function roomFromUrl(): string | null {
  const code = new URLSearchParams(location.search).get('room');
  return code && /^[1-9]\d{4}$/.test(code) ? code : null;
}

/** Keep the address bar in step, so reloading the page goes back into the room. */
export function setUrlRoom(code: string | null) {
  const url = new URL(location.href);
  if (code) url.searchParams.set('room', code);
  else url.searchParams.delete('room');
  history.replaceState(history.state, '', url.toString());
}

// ---- Talking to the server.

export async function createRoom(settings: GameSettings, turnSeconds: number): Promise<string> {
  const base = roomServer();
  if (!base) throw new Error('Online play is not set up yet.');
  const token = newToken();
  const body: CreateRoomRequest = { settings, turnSeconds, token };
  const res = await fetch(`${base}/rooms`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = (await res.json().catch(() => ({}))) as { code?: string; error?: string };
  if (!res.ok || !j.code) throw new Error(j.error ?? 'Could not create a room.');
  // The token that created the room is the host's seat.
  const all = JSON.parse(localStorage.getItem(TOKENS_KEY) ?? '{}');
  all[j.code] = token;
  localStorage.setItem(TOKENS_KEY, JSON.stringify(all));
  return j.code;
}

export async function findRoom(code: string): Promise<RoomSummary | null> {
  const base = roomServer();
  if (!base) throw new Error('Online play is not set up yet.');
  const res = await fetch(`${base}/rooms/${code}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error('The room server did not answer. Check your connection.');
  return res.json();
}

export type ConnStatus = 'connecting' | 'open' | 'reconnecting' | 'closed';

/** One player's live link to a room. */
export class RoomConnection {
  private ws: WebSocket | null = null;
  private tries = 0;
  private stopped = false;
  private ping: ReturnType<typeof setInterval> | null = null;
  status: ConnStatus = 'connecting';

  constructor(
    readonly code: string,
    private name: string,
    private on: { message: (m: ServerMsg) => void; status: (s: ConnStatus) => void },
  ) {
    this.open();
    document.addEventListener('visibilitychange', this.wake);
    window.addEventListener('online', this.wake);
  }

  /** Back from sleep or offline: reconnect at once instead of waiting. */
  private wake = () => {
    if (document.visibilityState === 'visible' && !this.stopped && this.ws?.readyState !== WebSocket.OPEN) {
      this.tries = 0;
      this.ws?.close();
      this.open();
    }
  };

  private setStatus(s: ConnStatus) {
    this.status = s;
    this.on.status(s);
  }

  private open() {
    const base = roomServer();
    if (!base) {
      this.on.message({ t: 'error', message: 'Online play is not set up yet.', fatal: true });
      return this.setStatus('closed');
    }
    const ws = new WebSocket(wsUrl(base, this.code));
    this.ws = ws;
    ws.onopen = () => {
      this.tries = 0;
      ws.send(JSON.stringify({ t: 'hello', token: tokenFor(this.code), name: this.name } satisfies ClientMsg));
      this.setStatus('open');
      if (this.ping) clearInterval(this.ping);
      // Keeps phone connections from being dropped as idle.
      this.ping = setInterval(() => this.send({ t: 'ping' }), 25000);
    };
    ws.onmessage = (e) => {
      try {
        const m = JSON.parse(e.data as string) as ServerMsg;
        if (m.t === 'error' && m.fatal) this.stop();
        this.on.message(m);
      } catch {
        /* ignore */
      }
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      if (this.ping) clearInterval(this.ping);
      if (this.stopped) return this.setStatus('closed');
      this.setStatus('reconnecting');
      const wait = Math.min(8000, 500 * 2 ** this.tries++);
      setTimeout(() => !this.stopped && this.ws === ws && this.open(), wait);
    };
  }

  send(msg: ClientMsg): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(msg));
    return true;
  }

  stop() {
    this.stopped = true;
    if (this.ping) clearInterval(this.ping);
    document.removeEventListener('visibilitychange', this.wake);
    window.removeEventListener('online', this.wake);
    this.ws?.close();
    this.setStatus('closed');
  }
}
