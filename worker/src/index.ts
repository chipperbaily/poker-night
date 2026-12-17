/**
 * Room server for online games: a Cloudflare Worker plus one Durable Object
 * per room. The object shuffles, deals and runs the table (the same engine,
 * bots and session code as the game itself, in src/online/room.ts); each
 * player only ever receives their own view over a WebSocket.
 *
 *   POST /rooms               create a room  -> { code }
 *   GET  /rooms/:code         is it there?    -> RoomSummary
 *   GET  /rooms/:code/ws      WebSocket for one player (first message: hello)
 *   POST /social/:action      friends, invites and leaderboards (src/online/social.ts),
 *                             all kept by one SocialHubObject
 *   GET  /social/ws           live connection for friends: first message { t: 'hello', auth };
 *                             the hub sends { t: 'poke' } when something changed for you.
 *                             Accounts with no live connection get phone notifications
 *                             (web push) for invites and friends sitting down instead.
 */
import { DurableObject } from 'cloudflare:workers';
import { CODE_RE, CreateRoomRequest, parseClientMsg, ServerMsg } from '../../src/online/protocol';
import { createRoomData, Room, RoomData } from '../../src/online/room';
import { SocialError, SocialHub } from '../../src/online/socialHub';
import { verifyFirebaseToken } from './firebase';

interface Env {
  ROOMS: DurableObjectNamespace<PokerRoom>;
  SOCIAL: DurableObjectNamespace<SocialHubObject>;
  /** The Firebase project used for Google/email sign-in (empty until it's set up). */
  FIREBASE_PROJECT_ID?: string;
}

/** Rooms nobody has used for this long are deleted. */
const IDLE_MS = 12 * 60 * 60 * 1000;
/** Saves wait this long, so a busy hand is written once, not on every click. */
const SAVE_DELAY_MS = 1500;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...CORS } });
}

function secureRandom(): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0] / 2 ** 32;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (url.pathname === '/' || url.pathname === '/health') return json({ ok: true, service: 'poker-night-rooms' });

    if (url.pathname === '/rooms' && req.method === 'POST') {
      let body: CreateRoomRequest;
      try {
        body = await req.json();
      } catch {
        return json({ error: 'Bad request' }, 400);
      }
      if (!body || typeof body.token !== 'string' || body.token.length < 8 || body.token.length > 64) return json({ error: 'Bad request' }, 400);
      // Pick a free five-digit code.
      for (let tries = 0; tries < 12; tries++) {
        const code = String(10000 + Math.floor(secureRandom() * 90000));
        const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
        const res = await stub.create(code, body);
        if (res === 'ok') return json({ code });
      }
      return json({ error: 'No free room codes right now. Try again.' }, 503);
    }

    if (url.pathname === '/social/ws') {
      if (req.headers.get('Upgrade') !== 'websocket') return json({ error: 'Expected a WebSocket' }, 426);
      return env.SOCIAL.get(env.SOCIAL.idFromName('hub')).fetch(req);
    }

    const social = url.pathname.match(/^\/social\/([a-z-]{2,20})$/);
    if (social && req.method === 'POST') {
      const text = await req.text();
      if (text.length > 10000) return json({ error: 'Too big' }, 413);
      let body: Record<string, unknown>;
      try {
        body = JSON.parse(text);
      } catch {
        return json({ error: 'Bad request' }, 400);
      }
      const res = await env.SOCIAL.get(env.SOCIAL.idFromName('hub')).call({ ...body, action: social[1] });
      return new Response(res.body, { status: res.status, headers: { 'Content-Type': 'application/json', ...CORS } });
    }

    const m = url.pathname.match(/^\/rooms\/(\d{5})(\/ws)?$/);
    if (m && CODE_RE.test(m[1])) {
      const stub = env.ROOMS.get(env.ROOMS.idFromName(m[1]));
      if (m[2]) {
        if (req.headers.get('Upgrade') !== 'websocket') return json({ error: 'Expected a WebSocket' }, 426);
        return stub.fetch(req);
      }
      const info = await stub.info();
      return info ? json(info) : json({ error: 'No room with that code' }, 404);
    }
    return json({ error: 'Not found' }, 404);
  },
};

export class PokerRoom extends DurableObject<Env> {
  private room: Room | null = null;
  /** Open sockets and whose they are (null until they say hello). */
  private sockets = new Map<WebSocket, string | null>();
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  /** When each socket last sent anything (players ping every few seconds). */
  private lastSeen = new Map<WebSocket, number>();
  private sweep: ReturnType<typeof setInterval> | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      const data = await ctx.storage.get<RoomData>('room');
      if (data) this.room = this.makeRoom(data);
    });
  }

  private makeRoom(data: RoomData): Room {
    return new Room(data, {
      now: () => Date.now(),
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
      send: (id, msg) => this.sendTo(id, msg),
      save: (d) => this.scheduleSave(d),
      random: secureRandom,
    });
  }

  /** Saves are batched so a busy hand isn't written on every click. */
  private scheduleSave(data: RoomData) {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.ctx.storage.put('room', data);
      void this.ctx.storage.setAlarm(Date.now() + IDLE_MS);
    }, SAVE_DELAY_MS);
  }

  private sendTo(id: string, msg: ServerMsg) {
    const text = JSON.stringify(msg);
    for (const [ws, who] of this.sockets) {
      if (who !== id) continue;
      try {
        ws.send(text);
      } catch {
        // The socket is closing; its close event tidies up.
      }
    }
  }

  async create(code: string, req: CreateRoomRequest): Promise<'ok' | 'taken'> {
    if (this.room && Date.now() - this.room.data.lastActive < IDLE_MS) return 'taken';
    const data = createRoomData(code, req.settings, req.turnSeconds, { token: req.token, name: req.settings?.playerName ?? 'Host', id: 'h' + code }, Date.now());
    this.room = this.makeRoom(data);
    await this.ctx.storage.put('room', data);
    await this.ctx.storage.setAlarm(Date.now() + IDLE_MS);
    return 'ok';
  }

  async info() {
    return this.room ? this.room.summary() : null;
  }

  async fetch(req: Request): Promise<Response> {
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    server.accept();
    this.sockets.set(server, null);
    this.lastSeen.set(server, Date.now());
    // Phones can vanish without closing their connection: drop any socket that has gone quiet,
    // so the table stops waiting on that player and the game checks or folds for them sooner.
    if (!this.sweep) {
      this.sweep = setInterval(() => {
        const now = Date.now();
        for (const [ws, at] of this.lastSeen) {
          if (now - at < 12000) continue;
          try {
            ws.close(4008, 'Quiet');
          } catch {
            /* already closed */
          }
          this.onClose(ws);
        }
        if (!this.sockets.size && this.sweep) {
          clearInterval(this.sweep);
          this.sweep = null;
        }
      }, 5000);
    }
    if (!this.room) {
      server.send(JSON.stringify({ t: 'error', message: 'No room with that code. It may have closed.', fatal: true } satisfies ServerMsg));
      server.close(4004, 'No room');
      this.sockets.delete(server);
      return new Response(null, { status: 101, webSocket: client });
    }
    server.addEventListener('message', (e) => this.onMessage(server, typeof e.data === 'string' ? e.data : ''));
    const gone = () => this.onClose(server);
    server.addEventListener('close', gone);
    server.addEventListener('error', gone);
    void req;
    return new Response(null, { status: 101, webSocket: client });
  }

  private onMessage(ws: WebSocket, raw: string) {
    this.lastSeen.set(ws, Date.now());
    const room = this.room;
    if (!room || raw.length > 20000) return;
    const msg = parseClientMsg(raw);
    if (!msg) return;
    const who = this.sockets.get(ws);
    if (who === undefined) return;
    if (who === null) {
      if (msg.t !== 'hello') return;
      const res = room.join(msg.token, msg.name, msg.rating);
      if ('error' in res) {
        ws.send(JSON.stringify({ t: 'error', message: res.error, fatal: true } satisfies ServerMsg));
        ws.close(4003, 'Refused');
        this.sockets.delete(ws);
        return;
      }
      this.sockets.set(ws, res.id);
      room.connect(res.id);
      return;
    }
    room.handle(who, msg);
    if (msg.t === 'leave' || !room.data.players.some((p) => p.id === who)) {
      this.sockets.delete(ws);
      try {
        ws.close(1000, 'Left');
      } catch {
        /* already closed */
      }
    }
  }

  private onClose(ws: WebSocket) {
    const who = this.sockets.get(ws);
    this.sockets.delete(ws);
    this.lastSeen.delete(ws);
    if (!who || !this.room) return;
    // Still connected on another tab or device?
    if ([...this.sockets.values()].includes(who)) return;
    this.room.disconnect(who);
  }

  async alarm() {
    const room = this.room;
    if (!room) return this.ctx.storage.deleteAll();
    if (Date.now() - room.data.lastActive >= IDLE_MS && !room.anyoneHere) {
      this.room = null;
      for (const ws of this.sockets.keys()) ws.close(4004, 'Room closed');
      this.sockets.clear();
      await this.ctx.storage.deleteAll();
    } else {
      await this.ctx.storage.setAlarm(room.data.lastActive + IDLE_MS);
    }
  }
}

/** One object holds every account, friendship, invite and weekly score (SQLite inside the object). */
export class SocialHubObject extends DurableObject<Env> {
  private hub: SocialHub;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.hub = new SocialHub({
      sql: ctx.storage.sql as unknown as ConstructorParameters<typeof SocialHub>[0]['sql'],
      now: () => Date.now(),
      random: secureRandom,
      verifyIdToken: (t) => verifyFirebaseToken(t, env.FIREBASE_PROJECT_ID ?? ''),
      poke: (ids) => this.poke(ids),
      // Phone notifications go straight to each browser's push service.
      fetch: (url, init) => fetch(url, init),
      isLive: (id) => this.isLive(id),
      defer: (job) => ctx.waitUntil(job),
    });
    // Keep-alive pings are answered without waking the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  /** A game's live connection (hibernates between messages, so idle sockets cost nothing). */
  async fetch(req: Request): Promise<Response> {
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    if (typeof message !== 'string' || message.length > 1000) return ws.close(1009, 'Too big');
    let msg: { t?: string; auth?: unknown };
    try {
      msg = JSON.parse(message);
    } catch {
      return;
    }
    if (msg.t !== 'hello') return;
    const id = await this.hub.accountFor(msg.auth);
    if (!id) return ws.close(4001, 'Not signed in');
    ws.serializeAttachment({ id });
    ws.send(JSON.stringify({ t: 'ready' }));
  }

  async webSocketClose(ws: WebSocket, code: number) {
    try {
      ws.close(code === 1005 ? 1000 : code);
    } catch {
      // Already closed.
    }
  }

  /** Has this account got the game open and showing? (The game closes its live connection when it's hidden.) */
  private isLive(id: string): boolean {
    return this.ctx.getWebSockets().some((ws) => (ws.deserializeAttachment() as { id?: string } | null)?.id === id);
  }

  private poke(ids: string[]) {
    const want = new Set(ids);
    const text = JSON.stringify({ t: 'poke' });
    for (const ws of this.ctx.getWebSockets()) {
      const who = (ws.deserializeAttachment() as { id?: string } | null)?.id;
      if (!who || !want.has(who)) continue;
      try {
        ws.send(text);
      } catch {
        // Closing; nothing to do.
      }
    }
  }

  /** Returns the reply as JSON text. */
  async call(body: Record<string, unknown>): Promise<{ status: number; body: string }> {
    try {
      return { status: 200, body: JSON.stringify(await this.hub.handle(body)) };
    } catch (e) {
      if (e instanceof SocialError) return { status: e.status, body: JSON.stringify({ error: e.message }) };
      console.error('social', e);
      return { status: 500, body: JSON.stringify({ error: 'Something went wrong on the server.' }) };
    }
  }
}
