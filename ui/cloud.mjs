// Pagebrisk PDF cloud features: Sign in with Google or an emailed code through Supabase, and calls to its functions.
// Off unless the build wrote cloud.json with a Supabase URL and public (anon or publishable) key.

const SESSION_KEY = 'pdfstudio.session';
const OFFLINE = 'You seem to be offline. Check your connection and try again.';
let configPromise;

/** Everything the build wrote, whether or not accounts are set up. */
export const siteConfig = fetch(new URL('cloud.json', import.meta.url)).then(response => response.ok ? response.json() : {}).catch(() => ({}));

export function cloudConfig() {
  configPromise ??= siteConfig.then(config => config?.supabaseUrl && config?.supabaseKey ? {...config, supabaseUrl: config.supabaseUrl.replace(/\/+$/, '')} : null);
  return configPromise;
}

const readSession = () => { try { return JSON.parse(localStorage.getItem(SESSION_KEY)); } catch { return null; } };
const writeSession = session => {
  try {
    if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else localStorage.removeItem(SESSION_KEY);
  } catch { /* private mode */ }
  dispatchEvent(new CustomEvent('pdfstudio-account', {detail: {email: session?.email || null}}));
};

/** Who is signed in, or null. */
export const currentPerson = () => {
  const session = readSession();
  return session?.email ? {name: session.name || '', email: session.email} : null;
};
export const signedInEmail = () => currentPerson()?.email || null;

async function authCall(config, path, body, token) {
  let response;
  try {
    response = await fetch(config.supabaseUrl + '/auth/v1/' + path, {
      method: 'POST', body: JSON.stringify(body),
      headers: {apikey: config.supabaseKey, 'Content-Type': 'application/json', ...(token ? {Authorization: 'Bearer ' + token} : {})},
    });
  } catch { throw Error(OFFLINE); }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw Object.assign(Error(response.status === 429 ? 'Too many attempts. Wait a minute and try again.' : 'The sign in did not finish. Try again.'), {status: response.status, code: data.error_code});
  }
  return data;
}

function keep(data) {
  const before = readSession();
  writeSession({
    email: data.user?.email || before?.email,
    name: data.user?.user_metadata?.full_name || data.user?.user_metadata?.name || before?.name || '',
    access: data.access_token,
    refresh: data.refresh_token,
    expires: Date.now() + (data.expires_in || 3600) * 1000,
  });
}

const urlSafe = bytes => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');

/** Where to send someone to choose a Google account, and the secret that turns the answer into a sign in (PKCE). */
export async function startSignIn(backTo) {
  const config = await cloudConfig();
  const secret = urlSafe(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = urlSafe(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret))));
  return {secret, url: config.supabaseUrl + '/auth/v1/authorize?' + new URLSearchParams({
    provider: 'google', redirect_to: backTo, code_challenge: challenge, code_challenge_method: 's256', prompt: 'select_account',
  })};
}

export async function finishSignIn(code, secret) {
  keep(await authCall(await cloudConfig(), 'token?grant_type=pkce', {auth_code: code, code_verifier: secret}));
}

/** Which ways to sign in the project has switched on, for example {google: true, email: true}. */
export async function signInWays() {
  const config = await cloudConfig();
  return (await (await fetch(config.supabaseUrl + '/auth/v1/settings', {headers: {apikey: config.supabaseKey}})).json()).external || {};
}

export async function sendCode(email) {
  await authCall(await cloudConfig(), 'otp', {email, create_user: true});
}

export async function verifyCode(email, code) {
  try { keep(await authCall(await cloudConfig(), 'verify', {type: 'email', email, token: code.replace(/\D/g, '')})); } catch (error) {
    throw error.code === 'otp_expired' ? Error('That code is wrong or has expired. Check the newest email, or send a new code.') : error;
  }
}

/** Also ends the sign in on the server. This device forgets it either way. */
export async function signOut() {
  const session = readSession();
  writeSession(null);
  const config = await cloudConfig();
  if (session && config) await authCall(config, 'logout?scope=local', {}, session.access).catch(() => {});
}

/** Deletes the account on the server (backend/supabase/migrations), then forgets it here. */
export async function deleteAccount() {
  const config = await cloudConfig();
  // Requests to sign keep files on the server, and only the function can delete those.
  if (config.requests) await callFunction('account', {action: 'delete'});
  else await callFunction('delete_account', {}, {path: '/rest/v1/rpc/'});
  writeSession(null);
}

let refreshing = null;
async function accessToken() {
  const config = await cloudConfig();
  const session = readSession();
  if (!session) return null;
  if (session.expires - Date.now() > 60_000) return session.access;
  refreshing ??= authCall(config, 'token?grant_type=refresh_token', {refresh_token: session.refresh})
    .then(keep, error => { if (error.status >= 400 && error.status < 500 && error.status !== 429) writeSession(null); else throw error; })
    .finally(() => { refreshing = null; });
  await refreshing;
  return readSession()?.access || null;
}

/** Calls an edge function. body is JSON or FormData. Returns parsed JSON, or the Response when raw. */
export async function callFunction(name, body, {auth = true, raw = false, path = '/functions/v1/'} = {}) {
  const config = await cloudConfig();
  if (!config) throw Error('Cloud features are not set up for this app.');
  const headers = {apikey: config.supabaseKey};
  if (auth) {
    const token = await accessToken();
    if (!token) throw Object.assign(Error('Sign in first.'), {status: 401});
    headers.Authorization = 'Bearer ' + token;
  }
  if (!(body instanceof FormData)) headers['Content-Type'] = 'application/json';
  let response;
  try {
    response = await fetch(config.supabaseUrl + path + name, {
      method: 'POST', headers, body: body instanceof FormData ? body : JSON.stringify(body),
    });
  } catch {
    throw Error(OFFLINE);
  }
  if (response.ok && raw) return response;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && auth) writeSession(null);
    throw Object.assign(Error(data.error || 'The server could not finish that. Try again.'), {status: response.status});
  }
  return data;
}
