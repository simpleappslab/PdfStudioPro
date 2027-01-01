import './crypto';

import {createClient, type SupabaseClient} from '@supabase/supabase-js';
import * as Apple from 'expo-apple-authentication';
import {createURL} from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';

import {sessionStorage} from './session-storage';
import {createStore} from './store';

const URL_ = process.env.EXPO_PUBLIC_SUPABASE_URL?.replace(/\/+$/, '');
const KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY;
/** Accounts need a server. Without one the app works fully, only signed out. */
export const accountsReady = !!(URL_ && KEY);
const NOT_READY = 'Accounts are not connected in this version of the app yet. Everything else works without one.';

const client = (options: object) => createClient(URL_!, KEY!, {auth: {flowType: 'pkce', detectSessionInUrl: false, ...options}});
const supabase = accountsReady ? client({storage: sessionStorage}) : null;

export type Person = {name: string; email: string};
const store = createStore<Person | null>(null);
export const usePerson = store.useValue;
supabase?.auth.onAuthStateChange((_event, session) => {
  const user = session?.user;
  store.set(user ? {name: user.user_metadata?.name || user.user_metadata?.full_name || '', email: user.email || ''} : null);
});

const need = () => {
  if (!supabase) throw Error(NOT_READY);
  return supabase;
};
function check(error: {message: string; status?: number; code?: string} | null) {
  if (!error) return;
  if (error.status === 429 || /rate limit/i.test(error.message)) throw Error('Too many tries. Wait a minute, then try again.');
  if (/signups not allowed/i.test(error.message) || error.code === 'otp_disabled') throw Error('NO_ACCOUNT');
  if (/expired|invalid.*(token|otp|code)|(token|otp).*invalid/i.test(error.message)) throw Error('That code is wrong or has expired. Check the newest email, or send a new code.');
  if (/network|fetch/i.test(error.message)) throw Error('You seem to be offline. Check your connection, then try again.');
  throw Error(error.message);
}

export type Ways = {google: boolean; apple: boolean; email: boolean};
const ways = createStore<Ways | 'offline' | null>(null);
/** The ways to sign in that are turned on at the server. Null until it has answered. */
export const useWays = ways.useValue;
export async function findWays(): Promise<Ways> {
  const known = ways.get();
  if (known && known !== 'offline') return known;
  ways.set(null);
  try {
    const answer = await fetch(`${URL_}/auth/v1/settings`, {headers: {apikey: KEY!}});
    const {external} = await answer.json();
    const found = {google: !!external.google, apple: !!external.apple, email: !!external.email};
    ways.set(found);
    return found;
  } catch {
    ways.set('offline');
    throw Error('You seem to be offline. Check your connection, then try again.');
  }
}
/** Asks the server first, so a provider that is off gives a clear message and not a broken page. */
async function checkProvider(name: 'google' | 'apple') {
  if (!(await findWays())[name]) throw Error(`Signing in with ${name === 'google' ? 'Google' : 'Apple'} is not turned on yet.`);
}

/** Opens the provider's own page in a safe browser window. Returns false when the person closes it. */
async function throughBrowser(auth: SupabaseClient, provider: 'google' | 'apple', options: object = {}) {
  await checkProvider(provider);
  const redirectTo = createURL('auth');
  const {data, error} = await auth.auth.signInWithOAuth({provider, options: {redirectTo, skipBrowserRedirect: true, ...options}});
  check(error);
  const result = await WebBrowser.openAuthSessionAsync(data!.url!, redirectTo);
  if (result.type !== 'success') return null;
  const answer = new URL(result.url).searchParams;
  if (answer.get('error')) throw Error(answer.get('error_description') || 'Sign in was not finished.');
  const done = await auth.auth.exchangeCodeForSession(answer.get('code') || '');
  check(done.error);
  return done.data.session;
}

export async function signInWithGoogle() { return !!await throughBrowser(need(), 'google'); }

export async function signInWithApple() {
  const auth = need();
  if (process.env.EXPO_OS !== 'ios' || !await Apple.isAvailableAsync()) return !!await throughBrowser(auth, 'apple');
  await checkProvider('apple');
  let answer: Apple.AppleAuthenticationCredential;
  try {
    answer = await Apple.signInAsync({requestedScopes: [Apple.AppleAuthenticationScope.FULL_NAME, Apple.AppleAuthenticationScope.EMAIL]});
  } catch (error: any) {
    if (error?.code === 'ERR_REQUEST_CANCELED') return false;
    throw Error('Apple sign in did not finish. Try again.');
  }
  const {error} = await auth.auth.signInWithIdToken({provider: 'apple', token: answer.identityToken!});
  check(error);
  // Apple shares the name only the first time, so it is saved right away.
  const name = [answer.fullName?.givenName, answer.fullName?.familyName].filter(Boolean).join(' ');
  if (name) await auth.auth.updateUser({data: {name}});
  return true;
}

export async function sendCode(email: string, create: {name: string} | null) {
  const {error} = await need().auth.signInWithOtp({email, options: {shouldCreateUser: !!create, data: create ?? undefined}});
  check(error);
}
export async function verifyCode(email: string, token: string) {
  const {error} = await need().auth.verifyOtp({email, token, type: 'email'});
  check(error);
}
export async function signOut() {
  await disconnectDrive();
  await supabase?.auth.signOut({scope: 'local'});
}
export async function deleteAccount() {
  const {error} = await need().rpc('delete_account');
  if (error) throw Error('Your account could not be deleted. Check your connection, then try again.');
  await signOut();
}

// Google Drive -----------------------------------------------------------------

/** Google's pass for saving files. It lasts an hour and is never written to the phone. */
let drivePass: {token: string; until: number} | null = null;
const drive = createStore(false);
export const useDriveConnected = drive.useValue;
export async function disconnectDrive() {
  drivePass = null;
  drive.set(false);
}

async function driveToken() {
  if (drivePass && drivePass.until > Date.now()) return drivePass.token;
  need();
  // Going through Google leaves a sign in on the server, so only someone with an account, who can delete it, gets this far.
  const person = store.get();
  if (!person) throw Error('Sign in first, then save to Google Drive.');
  // A separate sign in, so choosing a Drive never changes who is signed in to the app.
  const memory = new Map<string, string>();
  const separate = client({storageKey: 'drive', persistSession: true, autoRefreshToken: false,
    storage: {getItem: (key: string) => memory.get(key) ?? null, setItem: (key: string, value: string) => { memory.set(key, value); }, removeItem: (key: string) => { memory.delete(key); }}});
  // "drive.file" lets the app see only the files it saves itself.
  const session = await throughBrowser(separate, 'google', {scopes: 'https://www.googleapis.com/auth/drive.file', queryParams: {login_hint: person.email}});
  if (!session) return null;
  // Another Google account was picked and had no account here until this moment. Nobody asked for one, so it goes again.
  const {email, created_at, last_sign_in_at} = session.user;
  if (email !== person.email && Math.abs(Date.parse(last_sign_in_at ?? '') - Date.parse(created_at)) < 10_000) {
    const {error} = await separate.rpc('delete_account');
    if (error) throw Error('Google Drive did not connect. Check your connection, then try again.');
  }
  if (!session.provider_token) throw Error('Google did not allow saving to Drive. Try again and tick the Drive box.');
  drivePass = {token: session.provider_token, until: Date.now() + 55 * 60_000};
  drive.set(true);
  return drivePass.token;
}
export async function connectDrive() { return !!await driveToken(); }

/** Saves a file to the person's Google Drive. Returns false when they close the Google page. */
export async function saveToDrive(name: string, type: string, bytes: Uint8Array) {
  const token = await driveToken();
  if (!token) return false;
  const headers = {Authorization: `Bearer ${token}`};
  let answer: Response;
  try {
    answer = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id', {
      method: 'POST', body: JSON.stringify({name, mimeType: type}),
      headers: {...headers, 'Content-Type': 'application/json', 'X-Upload-Content-Type': type, 'X-Upload-Content-Length': String(bytes.length)},
    });
    const place = answer.headers.get('Location');
    if (answer.ok && place) answer = await fetch(place, {method: 'PUT', headers: {'Content-Type': type}, body: bytes as BodyInit});
  } catch {
    throw Error('The file did not reach Google Drive. Check your connection, then try again.');
  }
  if (answer.status === 401 || answer.status === 403) {
    const full = /storageQuota/i.test(await answer.text());
    if (full) throw Error('Your Google Drive is full. Free some space, then try again.');
    await disconnectDrive();
    throw Error('Google Drive needs you to connect again. Try once more.');
  }
  if (!answer.ok) throw Error('Google Drive could not save the file. Try again in a moment.');
  return true;
}
