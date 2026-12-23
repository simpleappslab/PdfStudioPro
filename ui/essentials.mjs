// PDF Studio Pro: printing, keyboard shortcuts, recovery of unsaved work, and offline use.
import {el, icon, bridge, isTyping} from './dom.mjs';
import {setZoom, stepZoom} from './viewer.mjs';
import {setTool} from './editor.mjs';

const $ = id => document.getElementById(id);
const app = $('pdf-app');
const native = Boolean(globalThis.Capacitor);
const mac = /mac|iphone|ipad/i.test(navigator.platform);
const op = name => document.querySelector(`[data-op="${name}"]`);

/** A small card at the bottom of the screen with one or two actions. */
function notice(text, actions) {
  const card = el('div', {class: 'notice', role: 'status'}, el('p', {text}), el('div', {class: 'notice-actions'}, ...actions.map(([label, action, primary]) =>
    el('button', {type: 'button', class: primary ? 'primary' : null, text: label, onclick: () => { card.remove(); action?.(); }}))));
  app.append(card);
  return card;
}

// ---- Print ----------------------------------------------------------------

let printSheet = null;
export async function print() {
  const studio = bridge();
  if (!studio?.ready || printSheet) return;
  if (globalThis.PDFStudioNative) {
    await studio.run(async () => {
      studio.status('Preparing to print…');
      await globalThis.PDFStudioNative.print(await studio.cleanData(), studio.name);
      studio.status('Choose a printer to finish.');
    });
    return;
  }
  await studio.run(async () => {
    const pages = studio.viewer.numPages;
    const sheet = el('div', {id: 'print-sheet', 'aria-hidden': 'true'});
    const urls = [];
    const clean = () => { sheet.remove(); for (const url of urls) URL.revokeObjectURL(url); printSheet = null; removeEventListener('afterprint', clean); };
    try {
      for (let index = 1; index <= pages; index++) {
        studio.status('Preparing page ' + index + ' of ' + pages + ' to print…');
        const page = await studio.viewer.getPage(index);
        const unit = page.getViewport({scale: 1});
        // Around 200 dots an inch, less for long documents so that memory lasts.
        const limit = pages > 60 ? 2_200_000 : 5_500_000;
        const view = page.getViewport({scale: Math.min(200 / 72, Math.sqrt(limit / (unit.width * unit.height)))});
        const canvas = el('canvas');
        canvas.width = Math.ceil(view.width);
        canvas.height = Math.ceil(view.height);
        await page.render({canvas, viewport: view, annotationMode: studio.pdfjs.AnnotationMode.ENABLE, intent: 'print'}).promise;
        const url = URL.createObjectURL(await studio.canvasBlob(canvas, 'image/jpeg', .92));
        canvas.width = canvas.height = 0;
        urls.push(url);
        const image = el('img', {src: url, alt: '', 'data-wide': unit.width > unit.height});
        sheet.append(image);
        await image.decode();
      }
      printSheet = sheet;
      document.body.append(sheet);
      addEventListener('afterprint', clean);
      studio.status('Choose a printer to finish.');
      window.print();
    } catch (error) { clean(); throw error; }
  });
}
globalThis.PDFStudioPrint = print;

// ---- Shortcuts ------------------------------------------------------------

const TOOL_KEYS = {v: 'select', e: 'textedit', t: 'text', h: 'highlight', d: 'ink', r: 'rect', o: 'ellipse', l: 'line', a: 'arrow', n: 'note'};
const HELP = [
  ['Open, save, print', ['Ctrl', 'O'], ['Ctrl', 'S'], ['Ctrl', 'P']], ['Undo, redo', ['Ctrl', 'Z'], ['Ctrl', 'Shift', 'Z']], ['Find text', ['Ctrl', 'F']],
  ['Zoom in, out, reset', ['Ctrl', '+'], ['Ctrl', '−'], ['Ctrl', '0']], ['Select, edit text', ['V'], ['E']], ['Add text, note', ['T'], ['N']],
  ['Highlight, draw', ['H'], ['D']], ['Rectangle, ellipse, line, arrow', ['R'], ['O'], ['L'], ['A']], ['Sign', ['S']],
  ['Duplicate, delete selection', ['Ctrl', 'D'], ['Del']], ['Move selection', ['Arrow keys']], ['Next, previous page', ['PgDn'], ['PgUp']], ['This list', ['?']],
];
const help = el('dialog', {id: 'shortcuts', 'aria-labelledby': 'shortcuts-title'},
  el('div', {class: 'pad-head'}, el('h2', {id: 'shortcuts-title', text: 'Keyboard shortcuts'}), el('button', {type: 'button', class: 'icon-control', 'aria-label': 'Close', onclick: () => help.close()}, icon('close'))),
  el('dl', {}, ...HELP.flatMap(([label, ...sets]) => [el('dt', {text: label}), el('dd', {}, ...sets.map(keys => el('span', {}, ...keys.map(key => el('kbd', {text: mac && key === 'Ctrl' ? '⌘' : key})))))])));
app.append(help);
export const showShortcuts = () => help.open || help.showModal();
globalThis.PDFStudioShortcuts = showShortcuts;

window.addEventListener('keydown', event => {
  if (document.querySelector('dialog[open]')) return;
  const studio = bridge();
  const command = mac ? event.metaKey : event.ctrlKey;
  const key = event.key.toLowerCase();
  const done = action => { event.preventDefault(); action(); };
  if (command && !event.altKey) {
    if (key === 'o') return done(() => $('open').click());
    if (!studio?.ready || app.hasAttribute('data-home')) return;
    if (key === 's') return done(() => { const save = op('save'); (event.shiftKey || !save || save.disabled ? op('save-as') : save)?.click(); });
    if (key === 'p') return done(() => void print());
    if (key === 'f') return done(() => { if (!app.hasAttribute('data-search')) $('workspace-search')?.click(); $('search').focus(); $('search').select(); });
    if (key === '=' || key === '+') return done(() => stepZoom(1));
    if (key === '-') return done(() => stepZoom(-1));
    if (key === '0') return done(() => setZoom('auto'));
    if (isTyping(event.target)) return;
    if (key === 'z') return done(() => op(event.shiftKey ? 'redo' : 'undo').click());
    if (key === 'y') return done(() => op('redo').click());
    return;
  }
  if (event.altKey || event.ctrlKey || event.metaKey || isTyping(event.target)) return;
  if (event.key === '?') return done(showShortcuts);
  if (!studio?.ready || app.hasAttribute('data-home')) return;
  if (event.key === 'PageDown' || event.key === 'PageUp') return done(() => $(event.key === 'PageDown' ? 'next' : 'prev').click());
  if (key === 's') return done(() => void globalThis.PDFStudioEditor.sign());
  if (TOOL_KEYS[key]) done(() => setTool(TOOL_KEYS[key]));
});

// ---- Unsaved work ---------------------------------------------------------

const session = crypto.randomUUID();
const alive = 'pdfstudio-session-';
if (navigator.locks) void navigator.locks.request(alive + session, () => new Promise(() => {}));
let opened;
function database() {
  opened ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('pdfstudio-drafts', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('drafts', {keyPath: 'id'});
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return opened;
}
async function drafts(mode, work) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const deal = db.transaction('drafts', mode);
    const request = work(deal.objectStore('drafts'));
    deal.oncomplete = () => resolve(request?.result);
    deal.onerror = deal.onabort = () => reject(deal.error);
  });
}
let draftTimer, kept = null;
async function keepDraft() {
  const studio = bridge();
  if (!studio?.ready || studio.busy) return;
  try {
    // A password-protected file is never written to storage without its protection.
    if (!studio.dirty || studio.encrypted) { if (kept) { kept = null; await drafts('readwrite', store => store.delete(session)); } return; }
    const {data} = studio;
    if (kept === data) return;
    await drafts('readwrite', store => store.put({id: session, name: studio.filename, data, time: Date.now()}));
    kept = data;
  } catch { /* private windows and full disks: editing still works */ }
}
const queueDraft = () => { clearTimeout(draftTimer); draftTimer = setTimeout(() => void keepDraft(), 1500); };
app.addEventListener('pdf-operation', ({detail}) => { if (!detail.active) queueDraft(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) void keepDraft(); });

async function offerDraft() {
  try {
    const {held = []} = await navigator.locks?.query() || {};
    const open = new Set(held.map(lock => lock.name));
    const lost = (await drafts('readonly', store => store.getAll())).filter(item => !open.has(alive + item.id)).sort((a, b) => b.time - a.time);
    const old = Date.now() - 14 * 864e5;
    for (const item of lost.filter((entry, index) => index > 2 || entry.time < old)) await drafts('readwrite', store => store.delete(item.id));
    const [last] = lost;
    if (!last || last.time < old || bridge()?.ready) return;
    const when = new Date(last.time).toLocaleString([], {dateStyle: 'medium', timeStyle: 'short'});
    const forget = () => void drafts('readwrite', store => store.delete(last.id)).catch(() => {});
    const card = notice('“' + last.name + '” has unsaved changes from ' + when + '.', [
      ['Discard', forget],
      ['Restore', async () => {
        await bridge().restore(last.data, last.name);
        if (!bridge().ready || bridge().data !== last.data) return;
        bridge().status('Your unsaved changes are back. Save when you are ready.');
        await keepDraft();
        forget();
      }, true],
    ]);
    app.addEventListener('pdf-document', () => card.remove(), {once: true});
  } catch { /* storage is not available */ }
}
void offerDraft();

// ---- Offline use and installing -------------------------------------------

if (!native && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  const replacing = Boolean(navigator.serviceWorker.controller);
  let reload = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (reload) location.reload(); });
  const start = () => navigator.serviceWorker.register('sw.js', {updateViaCache: 'none'}).then(registration => {
    const offer = worker => {
      if (!replacing) return;
      // Nothing is open yet, so there is nothing to lose: move to the new version straight away.
      if (!bridge()?.ready && !bridge()?.busy && !document.querySelector('dialog[open]')) {
        reload = true;
        worker.postMessage('update');
        return;
      }
      notice('A new version of PDF Studio is ready.', [['Later'], ['Update', () => {
        const go = () => { reload = true; worker.postMessage('update'); };
        if (bridge()?.ready && bridge().dirty) bridge().status('Save your document first, then reload to update.'); else go();
      }, true]]);
    };
    if (registration.waiting) offer(registration.waiting);
    registration.addEventListener('updatefound', () => {
      const worker = registration.installing;
      worker?.addEventListener('statechange', () => { if (worker.state === 'installed') offer(worker); });
    });
  }).catch(() => {});
  if (document.readyState === 'complete') start(); else addEventListener('load', start, {once: true});
}

let installPrompt = null;
addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installPrompt = event;
  app.dispatchEvent(new CustomEvent('pdf-installable'));
});
/** The shell can show an Install action while canInstall() is true. */
globalThis.PDFStudioInstall = {
  canInstall: () => Boolean(installPrompt),
  install: async () => { const prompt = installPrompt; installPrompt = null; await prompt?.prompt(); },
};
globalThis.launchQueue?.setConsumer(async ({files}) => {
  if (files?.length) await bridge().open(await files[0].getFile());
});
