import test from 'node:test';
import assert from 'node:assert/strict';
import {accountHandler} from '../backend/supabase/functions/_shared/account-handler.mjs';

const env = {SUPABASE_URL: 'https://p.example', SUPABASE_SERVICE_ROLE_KEY: 'service', SUPABASE_ANON_KEY: 'anon'};
const ask = (body, token = 'user-token') => new Request('https://f.example/account', {method: 'POST', body: JSON.stringify(body), headers: {authorization: 'Bearer ' + token}});

function backend({storageStatus = 200} = {}) {
  const calls = [];
  const reply = (value, status = 200) => new Response(JSON.stringify(value), {status});
  const fetch = async (url, init = {}) => {
    const path = String(url).replace(env.SUPABASE_URL, '');
    calls.push([init.method || 'GET', path.split('?')[0], init.body && JSON.parse(init.body)]);
    if (path === '/auth/v1/user') return init.headers.Authorization === 'Bearer user-token' ? reply({id: 'me', email: 'Me@example.com'}) : reply({}, 401);
    if (path.startsWith('/rest/v1/envelopes')) {
      assert.match(path, /owner_id=eq\.me/);
      return reply([{original_path: 'a/original.pdf', final_path: 'a/final.pdf'}, {original_path: 'b/original.pdf', final_path: null}]);
    }
    if (path.startsWith('/storage/')) return reply([], storageStatus);
    return reply({});
  };
  return {calls, handler: accountHandler(env, {fetch})};
}

test('deleting an account removes the stored files, then the user', async () => {
  const {calls, handler} = backend();
  const response = await handler(ask({action: 'delete'}));
  assert.equal(response.status, 200);
  assert.deepEqual(calls.slice(-2), [
    ['DELETE', '/storage/v1/object/envelopes', {prefixes: ['a/original.pdf', 'a/final.pdf', 'b/original.pdf']}],
    ['DELETE', '/auth/v1/admin/users/me', undefined],
  ]);
});

test('nothing is deleted without a valid sign in or a clear request', async () => {
  for (const [body, token, status] of [[{action: 'delete'}, 'other', 401], [{action: 'delete'}, 'anon', 401], [{}, 'user-token', 400]]) {
    const {calls, handler} = backend();
    assert.equal((await handler(ask(body, token))).status, status);
    assert.ok(calls.every(([method]) => method === 'GET'));
  }
});

test('the user stays when their files could not be removed, so they can try again', async t => {
  t.mock.method(console, 'error', () => {});
  const {calls, handler} = backend({storageStatus: 500});
  assert.equal((await handler(ask({action: 'delete'}))).status, 500);
  assert.ok(!calls.some(([, path]) => path.includes('/admin/')));
});
