// The parts of PDF Studio Pro that only a phone app can do: keep files in the phone's own Files app,
// share and print through the system, open PDFs sent from other apps, and feel right to the touch.
import { App } from '@capacitor/app';
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { Share } from '@capacitor/share';
import { SplashScreen } from '@capacitor/splash-screen';
import { Printer } from '@capgo/capacitor-printer';
import { fileName, freeName, incomingName } from './names.mjs';

const platform = Capacitor.getPlatform();
const app = document.getElementById('pdf-app');
const bridge = () => globalThis.PDFStudioBridge;
document.documentElement.dataset.native = platform;
// The browser's own file pickers would save to a place this app cannot find again.
for (const name of ['showSaveFilePicker', 'showOpenFilePicker']) delete globalThis[name];

// ---- Files -------------------------------------------------------------------

const FOLDER = platform === 'android' ? 'PDF Studio Pro/' : '';
const PLACE = platform === 'android' ? 'Documents › PDF Studio Pro' : 'Files › On My ' + (/iPad/.test(navigator.userAgent) ? 'iPad' : 'iPhone') + ' › PDF Studio Pro';

const base64 = data => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1));
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(data instanceof Blob ? data : new Blob([data]));
});
const write = async (data, path, directory) => (await Filesystem.writeFile({ path, directory, data: await base64(data), recursive: true })).uri;

let exporting = Promise.resolve();
/** Shares files through the system sheet. Rejects with an AbortError when it is closed without choosing. */
function share(files) {
  const job = exporting.then(async () => {
    const folder = 'exports/' + crypto.randomUUID() + '/';
    const uris = [];
    const taken = new Set();
    for (const file of files) {
      const name = freeName(fileName(file.name), taken);
      taken.add(name.toLowerCase());
      uris.push(await write(file, folder + name, Directory.Cache));
    }
    try {
      await Share.share({ files: uris, dialogTitle: 'Save or share' });
    } catch (error) {
      throw /cancel/i.test(error?.message ?? '') ? new DOMException('Sharing was cancelled.', 'AbortError') : error;
    }
  });
  exporting = job.catch(() => {});
  return job;
}

// Exports that finish together, such as the parts of a split PDF, go out as one share.
let waiting = [];
globalThis.PDFStudioDeliver = (data, name, type) => {
  waiting.push(new File([data], name, { type }));
  if (waiting.length === 1) setTimeout(() => {
    const files = waiting;
    waiting = [];
    share(files).catch(error => {
      if (error.name !== 'AbortError') bridge()?.status('Could not share ' + files[0].name + '.');
    });
  }, 100);
  return true;
};

// Where the open document was saved, so that saving again replaces that copy and nothing else.
let savedPath = null;
let savedFor = null;
app.addEventListener('pdf-opened', ({ detail }) => {
  savedPath = detail.file?.savedPath || null;
  savedFor = bridge().documentId;
});

/** Saves into the app's own folder, which the phone's Files app shows. */
globalThis.PDFStudioSave = async (data, name) => {
  if (savedFor !== bridge().documentId) savedPath = null;
  let path = savedPath;
  if (!path) {
    const { files } = await Filesystem.readdir({ path: FOLDER, directory: Directory.Documents }).catch(() => ({ files: [] }));
    path = FOLDER + freeName(fileName(name), new Set(files.map(file => file.name.toLowerCase())));
  }
  try {
    await write(data, path, Directory.Documents);
  } catch (first) {
    // Android does not let an app replace files from before it was reinstalled. A new name always works.
    console.warn('Save failed, trying a new name: ' + first?.message);
    path = FOLDER + freeName(fileName(name), new Set([path.slice(FOLDER.length).toLowerCase()]), String(Date.now()).slice(-6));
    try { await write(data, path, Directory.Documents); } catch {
      // No room or no permission: let the person choose a place instead of losing the work.
      await share([new File([data], name, { type: 'application/pdf' })]);
      return { message: 'Saved ' + name + '.' };
    }
  }
  savedPath = path;
  savedFor = bridge().documentId;
  return { path, name: path.slice(FOLDER.length), message: 'Saved in ' + PLACE + '.' };
};

async function print(data, name) {
  const uri = await write(data, 'print/document.pdf', Directory.Cache);
  await Printer.printFile({ path: uri, name, mimeType: 'application/pdf' });
}

const FEEL = {
  light: () => Haptics.impact({ style: ImpactStyle.Light }),
  success: () => Haptics.notification({ type: NotificationType.Success }),
  error: () => Haptics.notification({ type: NotificationType.Error }),
};
const haptic = kind => void FEEL[kind]?.().catch(() => {});

globalThis.PDFStudioNative = Object.freeze({ platform, share, print, haptic });

// ---- PDFs from other apps ------------------------------------------------------

// The native side copies each received PDF into its own folder first, and only those are read here.
const received = new Set();
async function receive(url) {
  const name = incomingName(url);
  if (!name || received.has(url)) return;
  received.add(url);
  try {
    const response = await fetch(Capacitor.convertFileSrc(url));
    if (!response.ok) throw Error('HTTP ' + response.status);
    const file = new File([await response.blob()], name, { type: 'application/pdf' });
    while (!globalThis.PDFStudioEditor || bridge()?.busy) await new Promise(resolve => setTimeout(resolve, 60));
    for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close('cancel');
    await bridge().open(file);
  } catch (error) {
    console.error('Could not open a received file: ' + error?.message);
    bridge()?.status('Could not open ' + name + '.');
  } finally {
    await Filesystem.deleteFile({ path: url }).catch(() => {});
  }
}
void App.addListener('appUrlOpen', ({ url }) => void receive(url));
void App.getLaunchUrl().then(launch => { if (launch?.url) void receive(launch.url); });

// ---- Phone behaviour -------------------------------------------------------------

void App.addListener('backButton', () => { if (!globalThis.PDFStudioBack?.()) void App.minimizeApp(); });

const syncBars = () => void SystemBars.setStyle({ style: document.body.hasAttribute('data-dark') ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => {});
new MutationObserver(syncBars).observe(document.body, { attributes: true, attributeFilter: ['data-dark', 'data-theme'] });

addEventListener('load', () => {
  syncBars();
  void SplashScreen.hide().catch(() => {});
  // Copies made for sharing and printing are not needed after a restart.
  for (const path of ['exports', 'print']) void Filesystem.rmdir({ path, directory: Directory.Cache, recursive: true }).catch(() => {});
  console.info('PDF Studio ready');
}, { once: true });
app.addEventListener('pdf-document', () => console.info('PDF Studio opened ' + bridge().viewer.numPages + ' pages'));
