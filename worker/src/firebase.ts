/**
 * Checks a Firebase Authentication ID token (from Google or email sign-in in
 * the game) without any Firebase library: the token is a JWT signed with one
 * of Google's published keys. See
 * https://firebase.google.com/docs/auth/admin/verify-id-tokens#verify_id_tokens_using_a_third-party_jwt_library
 */
const KEYS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

interface Jwk extends JsonWebKey {
  kid: string;
}

let cache: { keys: Map<string, CryptoKey>; until: number } | null = null;

async function signingKeys(): Promise<Map<string, CryptoKey>> {
  if (cache && cache.until > Date.now()) return cache.keys;
  const res = await fetch(KEYS_URL);
  if (!res.ok) throw new Error(`Google keys: HTTP ${res.status}`);
  const body = (await res.json()) as { keys: Jwk[] };
  const keys = new Map<string, CryptoKey>();
  for (const k of body.keys) keys.set(k.kid, await crypto.subtle.importKey('jwk', k, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']));
  const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get('Cache-Control') ?? '')?.[1] ?? 3600);
  cache = { keys, until: Date.now() + Math.min(maxAge, 6 * 3600) * 1000 };
  return keys;
}

const b64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const part = (s: string) => JSON.parse(new TextDecoder().decode(b64url(s)));

export async function verifyFirebaseToken(token: string, projectId: string): Promise<{ uid: string; email: string | null } | null> {
  if (!projectId) return null;
  const [h, p, sig] = token.split('.');
  if (!h || !p || !sig) return null;
  let header: { alg?: string; kid?: string };
  let claims: { aud?: string; iss?: string; sub?: string; exp?: number; iat?: number; auth_time?: number; email?: string; email_verified?: boolean; firebase?: { sign_in_provider?: string } };
  try {
    header = part(h);
    claims = part(p);
  } catch {
    return null;
  }
  if (header.alg !== 'RS256' || !header.kid) return null;
  const now = Date.now() / 1000;
  if (claims.aud !== projectId || claims.iss !== `https://securetoken.google.com/${projectId}`) return null;
  if (!claims.sub || claims.sub.length > 128 || !claims.exp || claims.exp < now || (claims.iat ?? 0) > now + 300 || (claims.auth_time ?? 0) > now + 300) return null;
  let key = (await signingKeys()).get(header.kid);
  if (!key) {
    cache = null; // Google may have rotated its keys.
    key = (await signingKeys()).get(header.kid);
  }
  if (!key) return null;
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64url(sig), new TextEncoder().encode(`${h}.${p}`));
  if (!ok) return null;
  return { uid: claims.sub, email: typeof claims.email === 'string' ? claims.email.slice(0, 200) : null };
}
