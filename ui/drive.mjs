// PDF Studio Pro: saves the open PDF to the person's own Google Drive. The file goes straight from this
// device to Google; we never see it. "drive.file" lets the app reach only the files it saved itself.
// Off unless the build knows a Google client id (PDFSTUDIO_GOOGLE_CLIENT_ID).
import {siteConfig} from './cloud.mjs';

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const ASKED = 'pdfstudio.drive-asked';
const ANSWER = 'pdfstudio.drive-answer';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id';
const bridge = () => globalThis.PDFStudioBridge;

let clientId = '';
// Google refuses its sign-in page inside apps that wrap a website, so the phone wrapper never offers this.
export const drive = siteConfig.then(config => {
  clientId = globalThis.PDFStudioNative ? '' : config?.googleClientId || '';
  return Boolean(clientId);
});
export const driveReady = () => Boolean(clientId);

/** Google's pass for an hour. Kept in memory only. */
let pass = null;
let waiting = null;

// drive-page.mjs leaves Google's answer here. A phone may have paused this tab meanwhile, so it also looks on return.
function collect() {
  let answer = null;
  try {
    answer = JSON.parse(localStorage.getItem(ANSWER));
    localStorage.removeItem(ANSWER);
  } catch { /* storage unavailable */ }
  if (!answer) return;
  const resume = waiting;
  waiting = null;
  if (answer.token) pass = {token: answer.token, until: Date.now() + (answer.seconds - 300) * 1000};
  if (!resume) return;
  if (answer.token) resume();
  else bridge()?.status(answer.problem === 'access_denied' ? 'Nothing was saved to Google Drive.' : answer.problem === 'scope'
    ? 'Google did not allow saving to Drive. Try again and tick the Drive box.' : 'Google sign in did not finish. Try again.');
}
addEventListener('storage', event => { if (event.key === ANSWER && event.newValue) collect(); });
addEventListener('focus', collect);
document.addEventListener('visibilitychange', () => { if (!document.hidden) collect(); });
collect();

/** Opens Google's page. This must run inside the press itself, or the browser blocks the window. */
function askGoogle(resume) {
  const state = [...crypto.getRandomValues(new Uint8Array(16))].map(byte => byte.toString(16).padStart(2, '0')).join('');
  try { localStorage.setItem(ASKED, state); } catch {
    bridge().status('This browser window blocks storage, so Google Drive cannot connect. Save a copy instead.');
    return;
  }
  const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: clientId, redirect_uri: new URL('drive.html', document.baseURI).href.split(/[?#]/)[0],
    response_type: 'token', scope: SCOPE, state, include_granted_scopes: 'false',
  });
  waiting = resume;
  // window.open, because a script on this page calls something else open.
  if (window.open(url, 'pdfstudio-google', 'popup,width=520,height=680')) bridge().status('Choose your account in the Google window.');
  else {
    waiting = null;
    bridge().status('Your browser blocked the Google window. Allow pop-ups for this site, then try again.');
  }
}

async function send(bytes, name) {
  let answer;
  try {
    answer = await fetch(UPLOAD, {
      method: 'POST', body: JSON.stringify({name, mimeType: 'application/pdf'}),
      headers: {Authorization: 'Bearer ' + pass.token, 'Content-Type': 'application/json', 'X-Upload-Content-Type': 'application/pdf', 'X-Upload-Content-Length': String(bytes.length)},
    });
    const place = answer.headers.get('location');
    if (answer.ok && !place) throw Error('no place');
    if (answer.ok) answer = await fetch(place, {method: 'PUT', body: bytes, headers: {'Content-Type': 'application/pdf'}});
  } catch {
    throw Error('The file did not reach Google Drive. Check your connection, then try again.');
  }
  if (answer.ok) return;
  if (answer.status === 403 && /storageQuota/i.test(await answer.text())) throw Error('Your Google Drive is full. Free some space, then try again.');
  if (answer.status === 401 || answer.status === 403) {
    pass = null;
    throw Error('Google Drive needs you to connect again. Try once more.');
  }
  throw Error('Google Drive could not save the file. Try again in a moment.');
}

export function saveToDrive() {
  const studio = bridge();
  if (!studio?.ready) { studio?.status('Open a PDF first.'); return; }
  if (!pass || pass.until < Date.now()) { askGoogle(saveToDrive); return; }
  return studio.run(async () => {
    studio.status('Saving ' + studio.filename + ' to Google Drive…');
    await send(await studio.outgoing(), studio.filename);
    studio.status('Saved ' + studio.filename + ' to your Google Drive.');
  });
}
