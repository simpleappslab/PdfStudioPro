// Thin clients for Supabase (Auth, PostgREST, Storage), Resend and HTTP replies.
// Plain fetch only, so the same code runs in Supabase Edge Functions (Deno) and in Node tests.
import {RequestError} from './core.mjs';

export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
};

export function json(body, status = 200) {
  return new Response(JSON.stringify(body), {status, headers: {...CORS, 'Content-Type': 'application/json'}});
}

/** Wraps a handler: CORS preflight, POST only, and RequestError → JSON error reply. */
export function serve(handler) {
  return async (request, ...rest) => {
    if (request.method === 'OPTIONS') return new Response(null, {status: 204, headers: CORS});
    if (request.method !== 'POST') return json({error: 'Use POST.'}, 405);
    try {
      return await handler(request, ...rest);
    } catch (error) {
      if (error instanceof RequestError) return json({error: error.message}, error.status);
      console.error(error);
      return json({error: 'Something went wrong on our side. Try again in a minute.'}, 500);
    }
  };
}

export function clientIp(request) {
  const forwarded = request.headers.get('x-forwarded-for') || '';
  return (forwarded.split(',')[0] || request.headers.get('cf-connecting-ip') || '').trim().slice(0, 64) || null;
}

export function userAgent(request) {
  return (request.headers.get('user-agent') || '').slice(0, 300) || null;
}

function namedKey(json) {
  try { return JSON.parse(json || '{}').default || ''; } catch { return ''; }
}

/** Headers that act with the service role. New secret keys are not JWTs, so they go on apikey only. */
export function serviceHeaders(key) {
  return key.startsWith('sb_') ? {apikey: key} : {apikey: key, Authorization: 'Bearer ' + key};
}

export function settings(env) {
  const url = (env.SUPABASE_URL || '').replace(/\/+$/, '');
  // Projects on the new API keys expose them as JSON dictionaries; older ones as the legacy JWT keys.
  const serviceKey = namedKey(env.SUPABASE_SECRET_KEYS) || env.SUPABASE_SERVICE_ROLE_KEY || '';
  const anonKey = namedKey(env.SUPABASE_PUBLISHABLE_KEYS) || env.SUPABASE_ANON_KEY || '';
  if (!url || !serviceKey) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set.');
  return {
    url, serviceKey, anonKey,
    siteUrl: env.SITE_URL || '',
    resendKey: env.RESEND_API_KEY || '',
    resendFrom: env.RESEND_FROM || 'PDF Studio Pro <onboarding@resend.dev>',
    resendUrl: env.RESEND_API_URL || 'https://api.resend.com/emails',
    // Both send a PDF to a server, so each stays off until it is switched on by name.
    requestsOn: env.SIGN_REQUESTS === 'on',
    officeOn: env.OFFICE_TO_PDF === 'on',
    envelopesPerDay: Number(env.ENVELOPES_PER_DAY || 10),
    conversionsPerDay: Number(env.CONVERSIONS_PER_DAY || 30),
    gotenbergUrl: (env.GOTENBERG_URL || '').replace(/\/+$/, ''),
    gotenbergUser: env.GOTENBERG_USERNAME || '',
    gotenbergPassword: env.GOTENBERG_PASSWORD || '',
  };
}

/** The signed-in user from the request's access token, or a 401. */
export async function requireUser(request, config, fetchImpl = fetch) {
  const header = request.headers.get('authorization') || '';
  const token = header.replace(/^Bearer\s+/i, '');
  if (!token || token === config.anonKey) throw new RequestError('Sign in first.', 401);
  const response = await fetchImpl(config.url + '/auth/v1/user', {
    headers: {Authorization: 'Bearer ' + token, apikey: config.anonKey || config.serviceKey},
  });
  if (!response.ok) throw new RequestError('Your sign-in has expired. Sign in again.', 401);
  const user = await response.json();
  if (!user?.id || !user.email) throw new RequestError('Sign in first.', 401);
  return {id: user.id, email: user.email.toLowerCase()};
}

export function database(config, fetchImpl = fetch) {
  const headers = serviceHeaders(config.serviceKey);
  async function call(path, init = {}) {
    const response = await fetchImpl(config.url + '/rest/v1/' + path, {
      ...init,
      headers: {...headers, 'Content-Type': 'application/json', Prefer: 'return=representation', ...init.headers},
    });
    const text = await response.text();
    if (!response.ok) throw new Error('Database ' + (init.method || 'GET') + ' ' + path.split('?')[0] + ' failed: ' + response.status + ' ' + text);
    return text ? JSON.parse(text) : null;
  }
  return {
    select: (table, query) => call(table + '?' + query),
    insert: (table, rows) => call(table, {method: 'POST', body: JSON.stringify(rows)}),
    update: (table, query, patch) => call(table + '?' + query, {method: 'PATCH', body: JSON.stringify(patch)}),
    /** Rows matching a filter, counted without fetching them. */
    async count(table, query) {
      const response = await fetchImpl(config.url + '/rest/v1/' + table + '?select=id&' + query, {
        method: 'HEAD', headers: {...headers, Prefer: 'count=exact'},
      });
      if (!response.ok) throw new Error('Database count ' + table + ' failed: ' + response.status);
      return Number((response.headers.get('content-range') || '*/0').split('/')[1]) || 0;
    },
  };
}

export const eq = value => 'eq.' + encodeURIComponent(value);

export function storage(config, bucket, fetchImpl = fetch) {
  const headers = serviceHeaders(config.serviceKey);
  const base = config.url + '/storage/v1';
  return {
    async upload(path, bytes) {
      const response = await fetchImpl(base + '/object/' + bucket + '/' + path, {
        method: 'POST', body: bytes, headers: {...headers, 'Content-Type': 'application/pdf', 'x-upsert': 'true'},
      });
      if (!response.ok) throw new Error('Upload failed: ' + response.status + ' ' + await response.text());
    },
    async download(path) {
      const response = await fetchImpl(base + '/object/' + bucket + '/' + path, {headers});
      if (!response.ok) throw new Error('Download failed: ' + response.status);
      return new Uint8Array(await response.arrayBuffer());
    },
    async remove(paths) {
      const response = await fetchImpl(base + '/object/' + bucket, {
        method: 'DELETE', body: JSON.stringify({prefixes: paths}), headers: {...headers, 'Content-Type': 'application/json'},
      });
      if (!response.ok) throw new Error('Deleting files failed: ' + response.status + ' ' + await response.text());
    },
    async signedUrl(path, seconds = 600, downloadName) {
      const response = await fetchImpl(base + '/object/sign/' + bucket + '/' + path, {
        method: 'POST', body: JSON.stringify({expiresIn: seconds}), headers: {...headers, 'Content-Type': 'application/json'},
      });
      if (!response.ok) throw new Error('Signing URL failed: ' + response.status);
      const {signedURL} = await response.json();
      const url = new URL(base + signedURL.replace(/^\/storage\/v1/, ''));
      if (downloadName) url.searchParams.set('download', downloadName);
      return url.toString();
    },
  };
}

function base64(bytes) {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary);
}

/** Sends one email through Resend. Without an API key it logs the email instead (local development). */
export async function sendEmail(config, {to, subject, html, text, replyTo, attachment}, fetchImpl = fetch) {
  if (!config.resendKey) {
    console.log('[email:dev] to=' + to + ' subject=' + JSON.stringify(subject) + ' text=' + JSON.stringify(text));
    return {id: 'dev'};
  }
  const body = {from: config.resendFrom, to: [to], subject, html, text};
  if (replyTo) body.reply_to = replyTo;
  if (attachment) body.attachments = [{filename: attachment.name, content: base64(attachment.bytes)}];
  const response = await fetchImpl(config.resendUrl, {
    method: 'POST', body: JSON.stringify(body),
    headers: {Authorization: 'Bearer ' + config.resendKey, 'Content-Type': 'application/json'},
  });
  if (!response.ok) {
    const detail = await response.text();
    console.error('Resend refused an email to ' + to + ': ' + response.status + ' ' + detail);
    throw new RequestError('The email to ' + to + ' could not be sent. Check the email settings.', 502);
  }
  return response.json();
}
