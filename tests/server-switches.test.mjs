import test from 'node:test';
import assert from 'node:assert/strict';
import {envelopeHandler} from '../backend/supabase/functions/_shared/envelope-handler.mjs';
import {convertHandler} from '../backend/supabase/functions/_shared/convert-handler.mjs';

const env = {SUPABASE_URL: 'https://p.example', SUPABASE_SERVICE_ROLE_KEY: 'service', SUPABASE_ANON_KEY: 'anon', GOTENBERG_URL: 'https://g.example'};
const ask = () => {
  const body = new FormData();
  body.append('pdf', new File(['%PDF-1.7'], 'a.pdf', {type: 'application/pdf'}));
  body.append('file', new File(['x'], 'a.docx'));
  return new Request('https://f.example/x', {method: 'POST', body, headers: {authorization: 'Bearer user'}});
};

for (const [name, make] of [['signing requests', envelopeHandler], ['Office conversion', convertHandler]]) {
  test(name + ' takes no file until it is switched on by name', async () => {
    const calls = [];
    const fetch = async (url, init = {}) => { calls.push([init.method || 'GET', String(url)]); return new Response(JSON.stringify({id: 'me', email: 'me@example.com'})); };
    for (const extra of [{}, {SIGN_REQUESTS: 'off', OFFICE_TO_PDF: 'off'}]) assert.equal((await make({...env, ...extra}, {fetch, PDFLib: {}})(ask())).status, 503);
    assert.ok(calls.every(([method, url]) => method === 'GET' && url.endsWith('/auth/v1/user')));
  });
}
