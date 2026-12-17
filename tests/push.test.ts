import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { SocialHub, Sql } from '../src/online/socialHub';
import { SessionResponse } from '../src/online/social';
import { b64url, buildPushRequest, deriveKeys, fromB64url, generateVapidKeys, isPushEndpoint } from '../src/online/webPush';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite');

function nodeSql(): Sql {
  const db = new DatabaseSync(':memory:');
  return {
    exec<T>(q: string, ...b: (string | number | null)[]) {
      const rows = db.prepare(q).all(...b) as T[];
      return { toArray: () => rows };
    },
  };
}

/** A pretend browser: its own key pair and secret, and the decrypting side of RFC 8291. */
async function fakeBrowser(endpoint = 'https://fcm.googleapis.com/fcm/send/abc123') {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
  const pub = new Uint8Array((await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer);
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const sub = { endpoint, keys: { p256dh: b64url(pub), auth: b64url(auth) } };
  const decrypt = async (body: Uint8Array): Promise<string> => {
    const salt = body.slice(0, 16);
    const idlen = body[20];
    const asPublic = body.slice(21, 21 + idlen);
    const sealed = body.slice(21 + idlen);
    const asKey = await crypto.subtle.importKey('raw', asPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: asKey }, pair.privateKey, 256));
    const { cek, nonce } = await deriveKeys(shared, auth, pub, asPublic, salt);
    const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
    const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, sealed));
    expect(plain.at(-1)).toBe(2);
    return new TextDecoder().decode(plain.slice(0, -1));
  };
  return { sub, decrypt };
}

describe('web push', () => {
  it('encrypts so only the subscribed browser can read it, and signs who sent it', async () => {
    const keys = await generateVapidKeys();
    const b = await fakeBrowser();
    const r = await buildPushRequest({ endpoint: b.sub.endpoint, ...b.sub.keys }, '{"hi":1}', keys, { subject: 'https://example.com/', ttl: 60, now: Date.UTC(2026, 11, 17) });
    expect(r.init.headers['Content-Encoding']).toBe('aes128gcm');
    expect(r.init.headers.TTL).toBe('60');
    expect(await b.decrypt(r.init.body)).toBe('{"hi":1}');
    // The VAPID token checks out with the public key, for the push service's own origin.
    const m = r.init.headers.Authorization.match(/^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/)!;
    expect(m[4]).toBe(keys.publicKey);
    const claims = JSON.parse(new TextDecoder().decode(fromB64url(m[2])));
    expect(claims.aud).toBe('https://fcm.googleapis.com');
    expect(claims.sub).toBe('https://example.com/');
    const pub = await crypto.subtle.importKey('raw', fromB64url(keys.publicKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, fromB64url(m[3]), new TextEncoder().encode(`${m[1]}.${m[2]}`));
    expect(ok).toBe(true);
  });

  it('only posts to real push services', () => {
    expect(isPushEndpoint('https://fcm.googleapis.com/fcm/send/x')).toBe(true);
    expect(isPushEndpoint('https://web.push.apple.com/QGz')).toBe(true);
    expect(isPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/x')).toBe(true);
    expect(isPushEndpoint('https://wns2-par02p.notify.windows.com/w/?token=x')).toBe(true);
    expect(isPushEndpoint('https://evil.example.com/fcm.googleapis.com')).toBe(false);
    expect(isPushEndpoint('https://fcm.googleapis.com.evil.com/x')).toBe(false);
    expect(isPushEndpoint('http://fcm.googleapis.com/x')).toBe(false);
    expect(isPushEndpoint('https://fcm.googleapis.com:8443/x')).toBe(false);
  });
});

function makeHub() {
  let now = Date.UTC(2026, 11, 17, 12);
  let seed = 7;
  const sent: { url: string; body: Uint8Array }[] = [];
  const jobs: Promise<unknown>[] = [];
  const live = new Set<string>();
  let status = 201;
  const hub = new SocialHub({
    sql: nodeSql(),
    now: () => now,
    random: () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    },
    verifyIdToken: async () => null,
    fetch: async (url, init) => {
      sent.push({ url, body: init.body });
      return { status };
    },
    isLive: (id) => live.has(id),
    defer: (j) => jobs.push(j),
  });
  const call = <T>(body: object) => hub.handle(body) as Promise<T>;
  const register = (name: string) => call<SessionResponse>({ action: 'register', name });
  const settle = async () => {
    await Promise.all(jobs.splice(0));
  };
  return { call, register, sent, settle, live, tick: (ms: number) => (now += ms), setStatus: (s: number) => (status = s) };
}

describe('phone notifications from the social hub', () => {
  it('pings a friend with the game closed when invited, once per couple of minutes', async () => {
    const h = makeHub();
    const ann = await h.register('Ann');
    const bob = await h.register('Bob');
    await h.call({ action: 'add-friend', auth: ann.creds, code: bob.account.code });
    const phone = await fakeBrowser();
    const key = await h.call<{ publicKey: string; available: boolean }>({ action: 'push-key' });
    expect(fromB64url(key.publicKey).length).toBe(65);
    expect(key.available).toBe(true);
    await h.call({ action: 'push-subscribe', auth: bob.creds, sub: phone.sub, prefs: { invites: true, sits: true } });

    await h.call({ action: 'invite', auth: ann.creds, friendIds: [bob.account.id], room: '12345', game: 'Omaha' });
    await h.settle();
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0].url).toBe(phone.sub.endpoint);
    expect(JSON.parse(await phone.decrypt(h.sent[0].body))).toEqual({ title: 'Ann invites you to Omaha', body: 'Room 12345 · tap to join', tag: 'invite-12345', room: '12345' });

    // Inviting again straight away doesn't ping twice.
    await h.call({ action: 'invite', auth: ann.creds, friendIds: [bob.account.id], room: '12345' });
    await h.settle();
    expect(h.sent).toHaveLength(1);
    h.tick(3 * 60_000);
    // With the game open in front of him, the in-game toast is enough.
    h.live.add(bob.account.id);
    await h.call({ action: 'invite', auth: ann.creds, friendIds: [bob.account.id], room: '12345' });
    await h.settle();
    expect(h.sent).toHaveLength(1);
    h.live.clear();
    await h.call({ action: 'invite', auth: ann.creds, friendIds: [bob.account.id], room: '12345' });
    await h.settle();
    expect(h.sent).toHaveLength(2);
  });

  it('pings friends when someone sits down, if they want that, at most every half hour', async () => {
    const h = makeHub();
    const ann = await h.register('Ann');
    const bob = await h.register('Bob');
    const cy = await h.register('Cy');
    await h.call({ action: 'add-friend', auth: ann.creds, code: bob.account.code });
    await h.call({ action: 'add-friend', auth: ann.creds, code: cy.account.code });
    const bobPhone = await fakeBrowser('https://fcm.googleapis.com/fcm/send/bob');
    const cyPad = await fakeBrowser('https://web.push.apple.com/cy');
    await h.call({ action: 'push-subscribe', auth: bob.creds, sub: bobPhone.sub, prefs: { invites: true, sits: true } });
    await h.call({ action: 'push-subscribe', auth: cy.creds, sub: cyPad.sub, prefs: { invites: true, sits: false } });

    await h.call({ action: 'me', auth: ann.creds, room: '22222', game: "Hold'em" });
    await h.settle();
    expect(h.sent.map((s) => s.url)).toEqual([bobPhone.sub.endpoint]);
    expect(JSON.parse(await bobPhone.decrypt(h.sent[0].body)).title).toBe("Ann sat down at Hold'em");
    // Checking in from the same table, or moving tables soon after, doesn't ping again.
    await h.call({ action: 'me', auth: ann.creds, room: '22222', game: "Hold'em" });
    await h.call({ action: 'me', auth: ann.creds, room: '33333', game: "Hold'em" });
    await h.settle();
    expect(h.sent).toHaveLength(1);
    h.tick(31 * 60_000);
    // A friend already at that table isn't told.
    await h.call({ action: 'me', auth: bob.creds, room: '44444' });
    h.sent.length = 0;
    await h.call({ action: 'me', auth: ann.creds, room: '44444', game: "Hold'em" });
    await h.settle();
    expect(h.sent).toHaveLength(0);
  });

  it('forgets a device whose subscription is gone, and on request', async () => {
    const h = makeHub();
    const ann = await h.register('Ann');
    const bob = await h.register('Bob');
    await h.call({ action: 'add-friend', auth: ann.creds, code: bob.account.code });
    const phone = await fakeBrowser();
    await h.call({ action: 'push-subscribe', auth: bob.creds, sub: phone.sub, prefs: { invites: true, sits: true } });
    h.setStatus(410);
    await h.call({ action: 'invite', auth: ann.creds, friendIds: [bob.account.id], room: '12345' });
    await h.settle();
    expect(h.sent).toHaveLength(1);
    h.setStatus(201);
    h.tick(5 * 60_000);
    await h.call({ action: 'invite', auth: ann.creds, friendIds: [bob.account.id], room: '12345' });
    await h.settle();
    expect(h.sent).toHaveLength(1);

    await h.call({ action: 'push-subscribe', auth: bob.creds, sub: phone.sub, prefs: { invites: true, sits: true } });
    await h.call({ action: 'push-unsubscribe', auth: bob.creds, endpoint: phone.sub.endpoint });
    h.tick(5 * 60_000);
    await h.call({ action: 'invite', auth: ann.creds, friendIds: [bob.account.id], room: '12345' });
    await h.settle();
    expect(h.sent).toHaveLength(1);
  });

  it('refuses subscriptions that point anywhere but a push service', async () => {
    const h = makeHub();
    const bob = await h.register('Bob');
    const phone = await fakeBrowser('https://example.com/steal');
    await expect(h.call({ action: 'push-subscribe', auth: bob.creds, sub: phone.sub, prefs: { invites: true, sits: true } })).rejects.toThrow(/didn't look right/);
    const ok = await fakeBrowser();
    await expect(h.call({ action: 'push-subscribe', auth: bob.creds, sub: { ...ok.sub, keys: { ...ok.sub.keys, auth: 'short' } }, prefs: { invites: true, sits: true } })).rejects.toThrow();
  });
});
