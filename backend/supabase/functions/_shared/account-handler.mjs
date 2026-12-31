// "account" function: a signed-in user deletes their own account and everything stored for it.
// The App Store asks for this in every app where people can create an account.
import {RequestError} from './core.mjs';
import {serve, settings, requireUser, database, storage, eq, json, serviceHeaders} from './platform.mjs';

const PAGE = 500;

export function accountHandler(env, {fetch: fetchImpl = fetch} = {}) {
  const config = settings(env);
  const db = database(config, fetchImpl);
  const files = storage(config, 'envelopes', fetchImpl);
  return serve(async request => {
    const user = await requireUser(request, config, fetchImpl);
    const body = await request.json().catch(() => null);
    if (body?.action !== 'delete') throw new RequestError('Unknown action.');
    // Files go first: once the rows are gone, nothing says where they were.
    for (let offset = 0; ; offset += PAGE) {
      const rows = await db.select('envelopes', 'select=original_path,final_path&order=id&owner_id=' + eq(user.id) + '&limit=' + PAGE + '&offset=' + offset);
      const paths = rows.flatMap(row => [row.original_path, row.final_path]).filter(Boolean);
      if (paths.length) await files.remove(paths);
      if (rows.length < PAGE) break;
    }
    // The tables point at the user, so their rows are deleted with it.
    const response = await fetchImpl(config.url + '/auth/v1/admin/users/' + encodeURIComponent(user.id), {
      method: 'DELETE', headers: serviceHeaders(config.serviceKey),
    });
    if (!response.ok) throw new Error('Deleting a user failed: ' + response.status + ' ' + await response.text());
    return json({deleted: true});
  });
}
