import { afterEach, describe, expect, it, vi } from 'vitest';
import { verifyFirebaseToken } from '../worker/src/firebase';

const b64url = (bytes: Uint8Array | string) => Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function setup() {
  const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ keys: [jwk] }), { headers: { 'Cache-Control': 'max-age=100' } }));
  const sign = async (claims: object, kid = 'k1') => {
    const h = b64url(JSON.stringify({ alg: 'RS256', kid }));
    const p = b64url(JSON.stringify(claims));
    const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(`${h}.${p}`)));
    return `${h}.${p}.${b64url(sig)}`;
  };
  return sign;
}

describe('Firebase ID token check', () => {
  afterEach(() => vi.unstubAllGlobals());
  const now = () => Math.floor(Date.now() / 1000);
  const good = () => ({ aud: 'proj', iss: 'https://securetoken.google.com/proj', sub: 'uid-1', iat: now() - 10, auth_time: now() - 10, exp: now() + 3000, email: 'a@example.com' });

  it('accepts a properly signed token for this project', async () => {
    const sign = await setup();
    expect(await verifyFirebaseToken(await sign(good()), 'proj')).toEqual({ uid: 'uid-1', email: 'a@example.com' });
  });

  it('refuses other projects, expired tokens, bad signatures and unset projects', async () => {
    const sign = await setup();
    expect(await verifyFirebaseToken(await sign({ ...good(), aud: 'other' }), 'proj')).toBeNull();
    expect(await verifyFirebaseToken(await sign({ ...good(), exp: now() - 5 }), 'proj')).toBeNull();
    const t = await sign(good());
    expect(await verifyFirebaseToken(t.slice(0, -4) + 'AAAA', 'proj')).toBeNull();
    expect(await verifyFirebaseToken(await sign(good(), 'unknown'), 'proj')).toBeNull();
    expect(await verifyFirebaseToken(t, '')).toBeNull();
  });
});
