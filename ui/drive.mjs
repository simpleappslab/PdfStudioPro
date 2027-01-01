// Pagebrisk PDF: saves to, and opens from, the person's own Google Drive. Files go straight between this
// device and Google; we never see them. "drive.file" lets the app reach only files it saved itself or that
// the person picked in Google's chooser (drive-pick.html).
// Off unless the build knows a Google client id (PDFSTUDIO_GOOGLE_CLIENT_ID). Opening also needs
// PDFSTUDIO_GOOGLE_API_KEY.
import {siteConfig} from './cloud.mjs';

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const ASKED = 'pdfstudio.drive-asked';
const ANSWER = 'pdfstudio.drive-answer';
const PICK = 'pdfstudio.drive-pick';
const FILES = 'https://www.googleapis.com/drive/v3/files/';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id';
const bridge = () => globalThis.PDFStudioBridge;

let clientId = '', canOpen = false;
// Google refuses its sign-in page inside apps that wrap a website, so the phone wrapper never offers this.
export const drive = siteConfig.then(config => {
  clientId = globalThis.PDFStudioNative ? '' : config?.googleClientId || '';
  canOpen = Boolean(clientId && config.googleApiKey);
  return Boolean(clientId);
});
export const driveReady = () => Boolean(clientId);
/** Whether people can also open a PDF from their Drive. */
export const driveOpens = () => canOpen;

/** Google's pass for an hour. Kept in memory only. */
let pass = null;
let waiting = null;

// drive-page.mjs or drive-pick.mjs leaves Google's answer here. A phone may have paused this tab meanwhile, so it also looks on return.
function collect() {
  let answer = null;
  try {
    answer = JSON.parse(localStorage.getItem(ANSWER));
    localStorage.removeItem(ANSWER);
  } catch { /* storage unavailable */ }
  if (!answer) return;
  const resume = waiting;
  waiting = null;
  if (answer.token && answer.seconds) pass = {token: answer.token, until: Date.now() + (answer.seconds - 300) * 1000};
  if (!resume) return;
  if (!answer.problem) resume(answer.file);
  else bridge()?.status({
    access_denied: 'Google Drive was not connected.', cancelled: 'No PDF was opened.',
    scope: 'Google did not allow access to Drive. Try again and tick the Drive box.',
    chooser: 'Google\u2019s file chooser did not load. Check your connection, then try again.',
  }[answer.problem] || 'Google sign in did not finish. Try again.');
}
addEventListener('storage', event => { if (event.key === ANSWER && event.newValue) collect(); });
addEventListener('focus', collect);
document.addEventListener('visibilitychange', () => { if (!document.hidden) collect(); });
collect();

/** Shows one of Google's pages. This must run inside the press itself, or the browser blocks the window. */
function openWindow(url, resume, words) {
  waiting = resume;
  // window.open, because a script on this page calls something else open.
  if (window.open(url, 'pdfstudio-google', 'popup,width=' + Math.min(900, screen.availWidth) + ',height=680')) bridge().status(words);
  else {
    waiting = null;
    bridge().status('Your browser blocked the Google window. Allow pop-ups for this site, then try again.');
  }
}

/** keep() puts something in this browser's storage for the next page. */
function keep(key, value) {
  try { localStorage.setItem(key, value); return true; } catch {
    bridge().status('This browser window blocks storage, so Google Drive cannot connect.');
    return false;
  }
}

/** Asks for Google's pass. The purpose tells drive-page.mjs whether to go on to the file chooser. */
function askGoogle(purpose, resume) {
  const state = purpose + '-' + [...crypto.getRandomValues(new Uint8Array(16))].map(byte => byte.toString(16).padStart(2, '0')).join('');
  if (!keep(ASKED, state)) return;
  const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: clientId, redirect_uri: new URL('drive.html', document.baseURI).href.split(/[?#]/)[0],
    response_type: 'token', scope: SCOPE, state, include_granted_scopes: 'false',
  });
  openWindow(url, resume, 'Choose your account in the Google window.');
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
  if (!pass || pass.until < Date.now()) { askGoogle('save', () => saveToDrive()); return; }
  return studio.run(async () => {
    studio.status('Saving ' + studio.filename + ' to Google Drive…');
    await send(await studio.outgoing(), studio.filename);
    studio.status('Saved ' + studio.filename + ' to your Google Drive.');
  });
}

async function receive({id, name}) {
  const studio = bridge();
  studio.status('Opening ' + name + ' from Google Drive…');
  let answer, bytes;
  try {
    answer = await fetch(FILES + encodeURIComponent(id) + '?alt=media&supportsAllDrives=true', {headers: {Authorization: 'Bearer ' + pass?.token}});
    if (answer.ok) bytes = await answer.arrayBuffer();
  } catch { /* said below */ }
  if (bytes) { await studio.open(new File([bytes], /\.pdf$/i.test(name) ? name : name + '.pdf', {type: 'application/pdf'})); return; }
  if (answer?.status === 401) pass = null;
  studio.status(!answer ? 'The file did not arrive from Google Drive. Check your connection, then try again.'
    : answer.status === 401 ? 'Google Drive needs you to connect again. Try once more.'
      : answer.status === 403 || answer.status === 404 ? 'Google Drive did not allow opening that file. Its owner may have turned off downloads.'
        : 'Google Drive could not open the file. Try again in a moment.');
}

/** Google's chooser runs in its own window, so its scripts never load next to an open PDF. */
export function openFromDrive() {
  if (!bridge()) return;
  const resume = file => { if (file) void receive(file); };
  if (!pass || pass.until < Date.now()) { askGoogle('open', resume); return; }
  if (keep(PICK, JSON.stringify({token: pass.token}))) openWindow('drive-pick.html', resume, 'Choose a PDF in the Google window.');
}
