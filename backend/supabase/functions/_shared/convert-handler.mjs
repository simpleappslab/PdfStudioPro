// "convert" function: a signed-in user turns an Office file into a PDF through Gotenberg.
// Gotenberg runs on Google Cloud Run behind HTTP basic auth; only this function knows the password.
import {RequestError} from './core.mjs';
import {serve, settings, requireUser, database, eq, CORS} from './platform.mjs';

export const OFFICE_TYPES = ['doc', 'docx', 'odt', 'rtf', 'txt', 'xls', 'xlsx', 'ods', 'csv', 'ppt', 'pptx', 'odp', 'pages', 'numbers', 'key'];
export const MAX_OFFICE_BYTES = 20 * 1024 * 1024;

export function officeExtension(name) {
  const match = /\.([a-z0-9]+)$/i.exec(String(name || ''));
  const extension = match?.[1].toLowerCase();
  return OFFICE_TYPES.includes(extension) ? extension : null;
}

export function convertHandler(env, {fetch: fetchImpl = fetch} = {}) {
  const config = settings(env);
  const db = database(config, fetchImpl);
  return serve(async request => {
    if (!config.gotenbergUrl || !config.officeOn) throw new RequestError('Office conversion is not set up yet.', 503);
    const user = await requireUser(request, config, fetchImpl);
    const form = await request.formData().catch(() => null);
    const file = form?.get('file');
    if (!file || typeof file === 'string') throw new RequestError('Attach the file to convert.');
    const extension = officeExtension(file.name);
    if (!extension) throw new RequestError('Choose a Word, Excel, PowerPoint, OpenDocument, RTF, CSV or text file.');
    if (file.size > MAX_OFFICE_BYTES) throw new RequestError('That file is over 20 MB.');

    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const today = await db.count('conversions', 'owner_id=' + eq(user.id) + '&at=gte.' + encodeURIComponent(since));
    if (today >= config.conversionsPerDay) throw new RequestError('You have converted ' + today + ' files today, the daily limit. Try again tomorrow.', 429);

    const upstream = new FormData();
    upstream.append('files', new Blob([await file.arrayBuffer()]), 'document.' + extension);
    const headers = {};
    if (config.gotenbergUser) headers.Authorization = 'Basic ' + btoa(config.gotenbergUser + ':' + config.gotenbergPassword);
    let response;
    try {
      response = await fetchImpl(config.gotenbergUrl + '/forms/libreoffice/convert', {method: 'POST', body: upstream, headers});
    } catch (error) {
      console.error('Gotenberg unreachable', error);
      throw new RequestError('The conversion service did not answer. Try again in a minute.', 502);
    }
    if (!response.ok) {
      console.error('Gotenberg ' + response.status + ': ' + (await response.text()).slice(0, 500));
      throw new RequestError(response.status === 400 ? 'That file could not be converted. It may be damaged or password protected.' : 'The conversion failed. Try again in a minute.', 502);
    }
    const pdf = new Uint8Array(await response.arrayBuffer());
    await db.insert('conversions', {owner_id: user.id, bytes: file.size});
    const name = String(file.name).replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Converted';
    return new Response(pdf, {headers: {...CORS, 'Content-Type': 'application/pdf', 'X-File-Name': encodeURIComponent(name + '.pdf'), 'Access-Control-Expose-Headers': 'X-File-Name'}});
  });
}
