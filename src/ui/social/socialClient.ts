/**
 * The game's side of friends, invites and the friends leaderboard. Talks to
 * the social hub on the room server (src/online/socialHub.ts).
 *
 * Nobody gets an account until they open 👫 Friends: then this device gets a
 * guest account (an id and secret key kept here). While you have one, the
 * game checks in about every 30 seconds while it's open, which is what shows
 * friends you're online and brings in their invites.
 */
import { useSyncExternalStore } from 'react';
import { ALL_POKER, BLACKJACK, Credentials, FriendInfo, InviteInfo, LeaderboardResponse, MeResponse, MyAccount, RankedBoardResponse, RankedMe, SessionResponse } from '../../online/social';
import { getVariant } from '../../engine';
import { loadProfile } from '../../storage/profile';
import { getOnlineName, roomServer, setOnlineName } from '../online/connection';

const CREDS_KEY = 'holdem.social';
const POLL_MS = 30_000;

export interface SocialState {
  creds: Credentials | null;
  account: MyAccount | null;
  friends: FriendInfo[];
  invites: InviteInfo[];
  weekEnds: number;
  /** The last check-in failed (offline, server down). */
  offline: boolean;
  /** The online room you're in right now, if any. */
  room: string | null;
  /** Your ranked standing, once fetched (updated after each ranked hand). */
  ranked: RankedMe | null;
}

function loadCreds(): Credentials | null {
  try {
    const c = JSON.parse(localStorage.getItem(CREDS_KEY) ?? 'null');
    return c && typeof c.id === 'string' && typeof c.key === 'string' ? c : null;
  } catch {
    return null;
  }
}

let state: SocialState = { creds: loadCreds(), account: null, friends: [], invites: [], weekEnds: 0, offline: false, room: null, ranked: null };
const listeners = new Set<() => void>();
function set(patch: Partial<SocialState>) {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}
function setCreds(c: Credentials | null) {
  if (c) localStorage.setItem(CREDS_KEY, JSON.stringify(c));
  else localStorage.removeItem(CREDS_KEY);
  set({ creds: c });
  // The live connection speaks for one account: start it again as the new one (or not at all).
  if (live) live.close(1000);
  else if (c) setTimeout(connectLive, 0);
}

export function useSocial(): SocialState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

export const socialAvailable = () => !!roomServer();

export class SocialApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function api<T>(action: string, body: object = {}): Promise<T> {
  const base = roomServer();
  if (!base) throw new SocialApiError("Friends aren't switched on in this copy of the game.", 0);
  let res: Response;
  try {
    res = await fetch(`${base}/social/${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new SocialApiError("Couldn't reach the server. Check your connection.", 0);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // This device's key no longer works (signed out elsewhere, or the account was folded into another).
    if (res.status === 401 && action !== 'firebase') {
      setCreds(null);
      set({ account: null, friends: [], invites: [], ranked: null });
    }
    throw new SocialApiError(data?.error ?? `Server error ${res.status}`, res.status);
  }
  return data as T;
}

const authed = <T>(action: string, body: object = {}) => {
  if (!state.creds) return Promise.reject(new SocialApiError('Not signed in.', 401));
  return api<T>(action, { ...body, auth: state.creds });
};

let ensuring: Promise<void> | null = null;
/** Make this device's guest account if it hasn't got one (one at a time, however often it's called). */
export function ensureAccount(): Promise<void> {
  ensuring ??= ensureOnce().finally(() => (ensuring = null));
  return ensuring;
}

async function ensureOnce(): Promise<void> {
  if (state.creds) {
    await refresh().catch((e) => {
      if (!state.account || e.status !== 0) throw e;
    });
    // Still signed in (a 401 clears it and a new guest account starts below).
    if (state.creds) return;
  }
  const r = await api<SessionResponse>('register', { name: getOnlineName() });
  setCreds(r.creds);
  set({ account: r.account });
  await refresh();
}

// ---- Presence: which room you're in, so friends can join you.

let presence: { room: string | null; game: string | null } = { room: null, game: null };
export function setPresence(room: string | null, game: string | null) {
  if (presence.room === room && presence.game === game) return;
  presence = { room, game };
  set({ room });
  if (state.creds) void refresh().catch(() => {});
}

let inflight: Promise<void> | null = null;
/** Check in: says you're online (and where), and fetches friends and invites. */
export function refresh(): Promise<void> {
  if (!state.creds) return Promise.resolve();
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const r = await authed<MeResponse>('me', { rating: Math.round(loadProfile().rating), room: presence.room, game: presence.game });
      set({ account: r.account, friends: r.friends, invites: r.invites, weekEnds: r.weekEnds, offline: false });
    } catch (e) {
      if (!(e instanceof SocialApiError) || e.status === 0) set({ offline: true });
      throw e;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

// ---- Live connection: the hub pokes this game when something changed for you (a new
// friend, an invite, a friend sitting down), and the game checks in at once. The
// 30-second check-ins below still run, so nothing is missed if the socket drops.

let live: WebSocket | null = null;
let liveRetry: ReturnType<typeof setTimeout> | null = null;
let liveFails = 0;
let livePing: ReturnType<typeof setInterval> | null = null;

function connectLive() {
  const base = roomServer();
  if (!base || !state.creds || live || liveRetry || document.visibilityState !== 'visible' || typeof WebSocket === 'undefined') return;
  let ws: WebSocket;
  try {
    ws = new WebSocket(`${base.replace(/^http/, 'ws')}/social/ws`);
  } catch {
    return;
  }
  live = ws;
  ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', auth: state.creds }));
  ws.onmessage = (e) => {
    let msg: { t?: string };
    try {
      msg = JSON.parse(String(e.data));
    } catch {
      return;
    }
    if (msg.t === 'ready') {
      liveFails = 0;
      if (livePing) clearInterval(livePing);
      // Mobile networks drop quiet sockets; a tiny ping keeps it open (answered without waking the server).
      livePing = setInterval(() => ws.readyState === WebSocket.OPEN && ws.send('ping'), 45_000);
    }
    if (msg.t === 'poke') void refresh().catch(() => {});
  };
  ws.onclose = (e) => {
    if (live === ws) live = null;
    if (livePing) clearInterval(livePing);
    livePing = null;
    if (e.code === 4001) return; // Signed out: the next check-in sorts it out.
    // Try again, waiting longer each time (up to a minute).
    liveFails++;
    liveRetry = setTimeout(() => {
      liveRetry = null;
      connectLive();
    }, Math.min(60_000, 1000 * 2 ** Math.min(6, liveFails)));
  };
}

let polling = false;
/** Keep checking in while the page is visible. Call once at startup. */
export function startSocialPolling() {
  if (polling) return;
  polling = true;
  const tick = () => {
    if (state.creds && document.visibilityState === 'visible') {
      void refresh().catch(() => {});
      connectLive();
    }
  };
  tick();
  // Your ranked bankroll lives on your account: fetch it, so Continue and Ranked use the latest.
  if (state.creds) void rankedBoard().catch(() => {});
  setInterval(tick, POLL_MS);
  document.addEventListener('visibilitychange', tick);
}

// ---- Friends

export async function addFriend(code: string): Promise<FriendInfo> {
  await ensureAccount();
  const r = await authed<{ friend: FriendInfo }>('add-friend', { code });
  await refresh().catch(() => {});
  return r.friend;
}

export async function removeFriend(friendId: string) {
  await authed('remove-friend', { friendId });
  set({ friends: state.friends.filter((f) => f.id !== friendId) });
}

export async function rename(name: string) {
  const r = await authed<{ account: MyAccount }>('rename', { name });
  // The same name at online tables.
  setOnlineName(r.account.name);
  set({ account: r.account });
}

/**
 * Your name changed at a table: friends see the same name. Only if you have an
 * account, and quietly (an offline or refused rename just keeps the old one).
 */
export function syncAccountName(name: string) {
  const n = name.trim();
  if (!state.creds || !state.account || !n || n === state.account.name) return;
  void authed<{ account: MyAccount }>('rename', { name: n })
    .then((r) => set({ account: r.account }))
    .catch(() => {});
}

export function friendLink(code: string): string {
  return `${location.origin}${location.pathname}?friend=${code}`;
}

export function friendFromUrl(): string | null {
  const c = new URLSearchParams(location.search).get('friend');
  return c && /^\d{5}$/.test(c) ? c : null;
}

// ---- Invites

export async function inviteFriends(friendIds: string[], room: string, game: string | null): Promise<number> {
  const r = await authed<{ sent: number }>('invite', { friendIds, room, game });
  return r.sent;
}

/** Accepting or turning down both clear the invite. */
export async function answerInvite(inviteId: string) {
  set({ invites: state.invites.filter((i) => i.id !== inviteId) });
  await authed('answer-invite', { inviteId }).catch(() => {});
}

// ---- Leaderboard

/** After each finished hand: big blinds won or lost (poker), or dollars (blackjack). Only with an account. */
export function reportResult(board: string, units: number) {
  if (!state.creds || !Number.isFinite(units)) return;
  void authed('report', { board, units }).catch(() => {});
}

export function leaderboard(board: string, last = false): Promise<LeaderboardResponse> {
  return authed<LeaderboardResponse>('leaderboard', { board, last });
}

export function boardName(board: string): string {
  if (board === ALL_POKER) return 'All poker';
  if (board === BLACKJACK) return 'Blackjack';
  try {
    return getVariant(board).name;
  } catch {
    return board;
  }
}

// ---- Bringing your account to another device

export const makeLinkCode = () => authed<{ code: string; expires: number }>('link-code');

export async function redeemLinkCode(code: string) {
  const r = await api<SessionResponse>('redeem-link', { code, ...(state.creds ? { auth: state.creds } : {}) });
  setCreds(r.creds);
  set({ account: r.account });
  await refresh().catch(() => {});
}

/** Sign in with a Firebase token: links this account, or switches to the one already linked. */
export async function signInWithToken(idToken: string) {
  await ensureAccount();
  const r = await authed<SessionResponse>('firebase', { idToken });
  setCreds(r.creds);
  set({ account: r.account });
  await refresh().catch(() => {});
}

/** Sign out on this device only; a fresh guest account starts next time you open Friends. */
export async function signOut() {
  await authed('sign-out').catch(() => {});
  setCreds(null);
  set({ account: null, friends: [], invites: [] });
}

const LAST_REPORT = 'holdem.social.lastReport';
/**
 * Report a finished poker hand once (a reconnect or reload showing the same
 * finished hand again doesn't count it twice). `key` names the hand.
 */
export function reportHandOnce(key: string, variantId: string, net: number, bigBlind: number) {
  if (!state.creds || !bigBlind) return;
  if (localStorage.getItem(LAST_REPORT) === key) return;
  localStorage.setItem(LAST_REPORT, key);
  reportResult(variantId, net / bigBlind);
}

// ---- Ranked

const LAST_RANKED = 'holdem.social.lastRanked';
/**
 * Report a finished ranked hand once: net big blinds and the average skill of
 * the opponents dealt in. The hub updates your skill rating, tier and week.
 */
export function reportRankedHandOnce(key: string, units: number, opp: number, people: boolean) {
  if (!state.creds || !Number.isFinite(units)) return;
  if (localStorage.getItem(LAST_RANKED) === key) return;
  localStorage.setItem(LAST_RANKED, key);
  void authed<{ me: RankedMe }>('ranked-hand', { units, opp, people })
    .then((r) => setRanked(r.me))
    .catch(() => {});
}

/** A ranked rebuy (the hub works out the fee from this week's count). */
export function reportRankedRebuy() {
  if (!state.creds) return;
  void authed<{ fee: number; me: RankedMe }>('ranked-rebuy')
    .then((r) => setRanked(r.me))
    .catch(() => {});
}

/** Your ranked standing from the server, keeping a bankroll change that hasn't been sent yet. */
function setRanked(me: RankedMe) {
  set({ ranked: stackToSend === null ? me : { ...me, week: { ...me.week, stack: stackToSend } } });
}

let stackTimer: ReturnType<typeof setTimeout> | null = null;
let stackToSend: number | null = null;
/**
 * Your ranked bankroll changed at a solo ranked table: keep it on your account so
 * it follows you to your other devices. Sent a moment later, once per burst of changes.
 */
export function reportRankedStack(stack: number) {
  if (!state.creds || !Number.isFinite(stack)) return;
  stackToSend = stack;
  if (state.ranked) set({ ranked: { ...state.ranked, week: { ...state.ranked.week, stack } } });
  if (stackTimer) return;
  stackTimer = setTimeout(() => {
    stackTimer = null;
    const send = stackToSend;
    stackToSend = null;
    if (send === null) return;
    void authed<{ me: RankedMe }>('ranked-stack', { stack: send })
      .then((r) => setRanked(r.me))
      .catch(() => {});
  }, 1500);
}

/**
 * This week's ranked bankroll: your account's when the server has answered, else this
 * device's copy (offline, or online play not set up).
 */
export function accountBankroll(local: { stack: number; rebuys: number }): { stack: number; rebuys: number } {
  const w = state.ranked?.week;
  return w ? { stack: w.stack, rebuys: Math.max(w.rebuys, local.rebuys) } : local;
}

export async function rankedBoard(last = false): Promise<RankedBoardResponse> {
  const r = await authed<RankedBoardResponse>('ranked-board', { last });
  setRanked(r.me);
  return r;
}
