// PDF Studio Pro cloud features: sign-in with an emailed code, and calls to the Supabase functions.
// Off unless the build wrote cloud.json with a Supabase URL and public (anon or publishable) key.

const SESSION_KEY = 'pdfstudio.session';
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

export function signedInEmail() {
  return readSession()?.email || null;
}

async function authCall(config, path, body) {
  const response = await fetch(config.supabaseUrl + '/auth/v1/' + path, {
    method: 'POST', body: JSON.stringify(body),
    headers: {apikey: config.supabaseKey, 'Content-Type': 'application/json'},
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = data.msg || data.message || data.error_description || '';
    if (response.status === 429) throw Error('Too many attempts. Wait a minute and try again.');
    if (/expired|invalid/i.test(message)) throw Error('That code is wrong or has expired. Check the newest email, or send a new code.');
    throw Error(message || 'Sign-in failed. Check your connection and try again.');
  }
  return data;
}

function keep(data) {
  writeSession({
    email: data.user?.email || readSession()?.email,
    access: data.access_token,
    refresh: data.refresh_token,
    expires: Date.now() + (data.expires_in || 3600) * 1000,
  });
}

export async function sendCode(email) {
  const config = await cloudConfig();
  await authCall(config, 'otp', {email, create_user: true});
}

export async function verifyCode(email, code) {
  const config = await cloudConfig();
  keep(await authCall(config, 'verify', {type: 'email', email, token: code.replace(/\s+/g, '')}));
}

export function signOut() {
  writeSession(null);
}

let refreshing = null;
async function accessToken() {
  const config = await cloudConfig();
  const session = readSession();
  if (!session) return null;
  if (session.expires - Date.now() > 60_000) return session.access;
  refreshing ??= authCall(config, 'token?grant_type=refresh_token', {refresh_token: session.refresh})
    .then(keep, () => writeSession(null))
    .finally(() => { refreshing = null; });
  await refreshing;
  return readSession()?.access || null;
}

/** Calls an edge function. body is JSON or FormData. Returns parsed JSON, or the Response when raw. */
export async function callFunction(name, body, {auth = true, raw = false} = {}) {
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
    response = await fetch(config.supabaseUrl + '/functions/v1/' + name, {
      method: 'POST', headers, body: body instanceof FormData ? body : JSON.stringify(body),
    });
  } catch {
    throw Error('You seem to be offline. Check your connection and try again.');
  }
  if (response.ok && raw) return response;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && auth) writeSession(null);
    throw Object.assign(Error(data.error || 'The server could not finish that. Try again.'), {status: response.status});
  }
  return data;
}
