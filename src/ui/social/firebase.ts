/**
 * Google and email sign-in, through Firebase Authentication. Firebase is only
 * used to prove who you are: the game hands the sign-in token to the social
 * hub once, which links your account to it, then signs out of Firebase again.
 *
 * Fill in FIREBASE_CONFIG from the Firebase console (Project settings → Your
 * apps → Web app) and FIREBASE_PROJECT_ID in worker/wrangler.jsonc. These
 * values are public: they ship inside every copy of the page. A build can also
 * set VITE_FIREBASE_CONFIG to the same object as JSON.
 */
import type { FirebaseOptions } from 'firebase/app';
import type { Auth } from 'firebase/auth';
import { signInWithToken } from './socialClient';

export const FIREBASE_CONFIG: FirebaseOptions | null = {
  apiKey: 'AIzaSyBgMZHJhOGF5T8A9CJXQXIc6XjGJiIhXMo',
  authDomain: 'poker-night-3f381.firebaseapp.com',
  projectId: 'poker-night-3f381',
  storageBucket: 'poker-night-3f381.firebasestorage.app',
  messagingSenderId: '735674900256',
  appId: '1:735674900256:web:111dc5a3162de030408145',
};

function config(): FirebaseOptions | null {
  const env = import.meta.env.VITE_FIREBASE_CONFIG as string | undefined;
  if (env) {
    try {
      return JSON.parse(env);
    } catch {
      /* fall back to the built-in one */
    }
  }
  return FIREBASE_CONFIG;
}

export const signInAvailable = () => !!config();

let auth: Promise<Auth> | null = null;
/** Firebase loads only when someone signs in, so it never slows the game down. */
function getAuthLazy(): Promise<Auth> {
  if (!auth) {
    auth = (async () => {
      const [{ initializeApp }, { getAuth }] = await Promise.all([import('firebase/app'), import('firebase/auth')]);
      return getAuth(initializeApp(config()!));
    })();
  }
  return auth;
}

async function finish(a: Auth) {
  const user = a.currentUser;
  if (!user) throw new Error('Sign-in was cancelled.');
  const token = await user.getIdToken();
  try {
    await signInWithToken(token);
  } finally {
    const { signOut } = await import('firebase/auth');
    await signOut(a).catch(() => {});
  }
}

/** Friendly words for Firebase's error codes. */
function explain(e: unknown): Error {
  const code = (e as { code?: string })?.code ?? '';
  const words: Record<string, string> = {
    'auth/popup-closed-by-user': 'Sign-in was cancelled.',
    'auth/cancelled-popup-request': 'Sign-in was cancelled.',
    'auth/invalid-credential': "That email and password don't match.",
    'auth/wrong-password': "That email and password don't match.",
    'auth/user-not-found': 'No account with that email yet. Tap "Create account".',
    'auth/email-already-in-use': 'That email already has an account. Tap "Sign in" instead.',
    'auth/weak-password': 'Pick a password of at least 6 characters.',
    'auth/invalid-email': "That doesn't look like an email address.",
    'auth/too-many-requests': 'Too many tries. Wait a few minutes and try again.',
    'auth/network-request-failed': "Couldn't reach Google. Check your connection.",
    'auth/unauthorized-domain': "Sign-in isn't allowed from this web address yet (add it under Authorized domains in Firebase).",
    'auth/operation-not-allowed': "This way of signing in isn't switched on yet.",
  };
  return new Error(words[code] ?? (e instanceof Error ? e.message : 'Sign-in failed.'));
}

export async function signInWithGoogle() {
  try {
    const a = await getAuthLazy();
    const { GoogleAuthProvider, signInWithPopup } = await import('firebase/auth');
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    await signInWithPopup(a, provider);
    await finish(a);
  } catch (e) {
    throw explain(e);
  }
}

export async function signInWithEmail(email: string, password: string, create: boolean) {
  try {
    const a = await getAuthLazy();
    const fb = await import('firebase/auth');
    if (create) await fb.createUserWithEmailAndPassword(a, email.trim(), password);
    else await fb.signInWithEmailAndPassword(a, email.trim(), password);
    await finish(a);
  } catch (e) {
    throw explain(e);
  }
}

export async function sendPasswordReset(email: string) {
  try {
    const a = await getAuthLazy();
    const { sendPasswordResetEmail } = await import('firebase/auth');
    await sendPasswordResetEmail(a, email.trim());
  } catch (e) {
    throw explain(e);
  }
}
