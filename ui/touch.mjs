// Pagebrisk PDF: how the app behaves in the hand. Back, haptics, swipe rows, action sheets and
// sharing. Works in the browser, from the Home Screen and inside the Android and iPhone apps, where
// mobile/native.js supplies globalThis.PDFStudioNative.
import {el, icon} from './icons.mjs';

const app = document.getElementById('pdf-app');
const byId = id => document.getElementById(id);
const coarse = matchMedia('(pointer: coarse)');
const compact = matchMedia('(max-width: 900px)');
const native = () => globalThis.PDFStudioNative;
const isPhoneApple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
/** Opened from the Home Screen as its own app. */
export const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
if (standalone) document.documentElement.setAttribute('data-standalone', '');

/** A short tap you can feel: 'light', 'success' or 'error'. iPhone browsers have no such feature. */
export function buzz(kind = 'light') {
  if (native()) native().haptic(kind);
  else if (coarse.matches) navigator.vibrate?.(kind === 'light' ? 10 : kind === 'success' ? [12, 60, 12] : [30, 50, 30]);
}
document.addEventListener('click', event => {
  if (event.isTrusted && coarse.matches && event.target.closest?.('.workspace-rail button, .home-action, .tool-row, #edit-tools button, .sheet-handle')) buzz();
}, true);

// ---- Back --------------------------------------------------------------------

const click = id => { byId(id)?.click(); return true; };
const shown = id => { const node = byId(id); return Boolean(node && !node.hidden); };

/** Goes one step back, as the Android back button and the iPhone edge swipe do. False when there is nothing left. */
export function goBack() {
  const dialog = [...document.querySelectorAll('dialog[open]')].at(-1);
  if (dialog) {
    if (dialog.dispatchEvent(new Event('cancel', {cancelable: true}))) dialog.close('cancel');
    return true;
  }
  if (shown('shell-menu')) {
    byId('shell-menu').dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
    return true;
  }
  if (shown('compare-workspace')) return click('compare-close');
  if (shown('batch-workspace')) return click('batch-close');
  if (app.hasAttribute('data-home')) return false;
  if (compact.matches && app.dataset.panel) {
    const tools = byId('document-tools');
    const back = tools.querySelector('.tools-back');
    if (app.dataset.panel === 'tools' && !back.hidden) { back.click(); return true; }
    return click(app.dataset.panel === 'pages' ? 'mobile-pages' : 'mobile-tools');
  }
  if (app.hasAttribute('data-search')) return click('workspace-search');
  if (compact.matches && app.hasAttribute('data-markup')) return click('dock-markup');
  return click('workspace-home');
}
globalThis.PDFStudioBack = goBack;

// iPhone apps have no back button: people swipe in from the left edge. Safari keeps that gesture for itself.
if (isPhoneApple) {
  let start = null;
  addEventListener('touchstart', event => {
    const [touch] = event.touches;
    start = (standalone || native()) && event.touches.length === 1 && touch.clientX < 22 ? {x: touch.clientX, y: touch.clientY} : null;
  }, {passive: true});
  addEventListener('touchend', event => {
    const [touch] = event.changedTouches;
    if (start && touch.clientX - start.x > 70 && Math.abs(touch.clientY - start.y) < 60 && goBack()) buzz();
    start = null;
  }, {passive: true});
  addEventListener('touchcancel', () => { start = null; }, {passive: true});
}

// ---- Action sheet ------------------------------------------------------------

const sheetTitle = el('h2', {id: 'action-sheet-title'});
const sheetBody = el('div', {class: 'action-sheet-body'});
const sheet = el('dialog', {id: 'action-sheet', 'aria-labelledby': 'action-sheet-title'},
  sheetTitle, sheetBody, el('button', {type: 'button', class: 'action-sheet-cancel', onclick: () => sheet.close('cancel')}, 'Cancel'));
app.append(sheet);
sheet.addEventListener('click', event => { if (event.target === sheet) sheet.close('cancel'); });

/** Shows choices from the bottom of the screen. Each is [icon, label, action, 'danger' for a destructive one]. */
export function openSheet(title, choices, content = null) {
  sheetTitle.textContent = title;
  sheetBody.replaceChildren(...(content ? [content] : []), ...choices.map(([glyph, label, action, kind]) =>
    el('button', {type: 'button', class: kind || null, onclick: () => { sheet.close(); action(); }}, icon(glyph), label)));
  if (!sheet.open) sheet.showModal();
}

/** Adds swipe left (shows Remove) and press and hold (opens the action sheet) to a list row. */
export function touchRow(row, {hold, remove}) {
  const face = row.querySelector('.home-file-open');
  const width = 88;
  const action = el('button', {type: 'button', class: 'row-remove', tabindex: '-1', 'aria-hidden': 'true', onclick: remove}, 'Remove');
  row.prepend(action);
  let at = null;
  let swallow = false;
  const place = x => { row.style.setProperty('--slide', x + 'px'); row.toggleAttribute('data-open', x === -width); };
  row.addEventListener('touchstart', event => {
    swallow = false;
    if (event.touches.length > 1 || event.target.closest('.row-remove, .home-file-forget, .home-file-more')) return;
    for (const other of row.parentElement.querySelectorAll('[data-open]')) if (other !== row) { other.style.setProperty('--slide', '0px'); other.removeAttribute('data-open'); }
    const [touch] = event.touches;
    at = {x: touch.clientX, y: touch.clientY, from: row.hasAttribute('data-open') ? -width : 0, slide: 0, axis: ''};
    at.timer = setTimeout(() => { if (at && !at.axis) { swallow = true; at = null; buzz(); hold(); } }, 480);
  }, {passive: true});
  row.addEventListener('touchmove', event => {
    if (!at) return;
    const [touch] = event.touches;
    const dx = touch.clientX - at.x, dy = touch.clientY - at.y;
    if (!at.axis && Math.hypot(dx, dy) > 8) {
      at.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      clearTimeout(at.timer);
      if (at.axis === 'x') row.setAttribute('data-sliding', '');
    }
    if (at.axis !== 'x') return;
    event.preventDefault();
    at.slide = Math.min(0, Math.max(-width - 24, at.from + dx));
    place(at.slide);
  }, {passive: false});
  const end = event => {
    // Lifting the finger after a long press must not press what has just appeared under it.
    if (!at) { if (swallow) { swallow = false; event.preventDefault(); } return; }
    clearTimeout(at.timer);
    row.removeAttribute('data-sliding');
    if (at.axis === 'x') { swallow = true; place(at.slide < -width / 2 ? -width : 0); }
    else if (at.from) { swallow = true; place(0); }
    at = null;
  };
  row.addEventListener('touchend', end);
  row.addEventListener('touchcancel', end);
  // The tap that ends a swipe or a long press must not also open the file.
  face.addEventListener('click', event => { if (swallow) { swallow = false; event.stopImmediatePropagation(); event.preventDefault(); } }, true);
  row.addEventListener('contextmenu', event => { if (coarse.matches) event.preventDefault(); });
}

// ---- Sharing and saving ------------------------------------------------------

const probe = () => new File(['%PDF-'], 'probe.pdf', {type: 'application/pdf'});
export const canShare = () => {
  if (native()) return true;
  try { return Boolean(coarse.matches && navigator.canShare?.({files: [probe()]})); } catch { return false; }
};

/** Opens the share sheet. Resolves once shared and rejects with an AbortError when the person changes their mind. */
export async function shareFiles(files) {
  if (native()) return native().share(files);
  try { await navigator.share({files}); } catch (error) {
    if (error.name !== 'NotAllowedError') throw error;
    // Preparing the file took longer than the browser lets a tap count, so ask for one more.
    await new Promise((resolve, reject) => {
      const stop = () => reject(new DOMException('Sharing was cancelled.', 'AbortError'));
      const onClose = () => { if (sheet.returnValue === 'cancel') stop(); };
      sheet.returnValue = 'cancel';
      sheet.addEventListener('close', onClose, {once: true});
      openSheet(files.length === 1 ? files[0].name + ' is ready' : files.length + ' files are ready', []);
      sheetBody.replaceChildren(el('button', {type: 'button', onclick: () => {
        sheet.removeEventListener('close', onClose);
        sheet.close();
        navigator.share({files}).then(resolve, reject);
      }}, icon('share'), 'Save or share'));
    });
  }
}

/** Shares the open PDF as it is now, with its password if it has one. */
export async function shareDocument() {
  const studio = globalThis.PDFStudioBridge;
  if (!studio?.ready) return;
  await studio.run(async () => {
    const before = byId('status').textContent;
    studio.status('Preparing ' + studio.filename + '…');
    const data = await studio.outgoing();
    studio.status(before);
    await shareFiles([new File([data], studio.filename, {type: 'application/pdf'})]);
  });
}

// The engine hands over finished files here. Returning nothing means the browser downloads them as usual.
// Opened from the iPhone Home Screen there is no download list, so files go through the share sheet.
if (!native() && standalone && isPhoneApple && canShare()) {
  let waiting = [];
  globalThis.PDFStudioDeliver = (data, name, type) => {
    waiting.push(new File([data], name, {type}));
    if (waiting.length === 1) setTimeout(() => {
      const files = waiting;
      waiting = [];
      shareFiles(files).catch(error => { if (error.name !== 'AbortError') globalThis.PDFStudioBridge.status('Could not share ' + files[0].name + '.'); });
    }, 100);
    return true;
  };
  globalThis.PDFStudioSave = async (data, name) => {
    await shareFiles([new File([data], name, {type: 'application/pdf'})]);
    return {message: 'Saved ' + name + '.'};
  };
}
app.addEventListener('pdf-saved', () => buzz('success'));
app.addEventListener('pdf-operation', ({detail}) => { if (detail.error) buzz('error'); });

// ---- Adding the app to the phone ---------------------------------------------

const DISMISSED = 'pdfstudio.install-card';
const dismissed = () => { try { return localStorage.getItem(DISMISSED) === '1'; } catch { return false; } };

/** A card for Home that offers to put the app on the phone, or null when it does not apply. */
export function installCard() {
  if (native() || standalone || dismissed() || !coarse.matches || !compact.matches) return null;
  const prompt = globalThis.PDFStudioInstall?.canInstall();
  if (!prompt && !isPhoneApple) return null;
  const card = el('section', {class: 'install-card', 'aria-label': 'Get the app'},
    el('img', {src: 'assets/icon-192.png', alt: '', width: '48', height: '48'}),
    el('p', {}, el('strong', {text: 'Use it like an app'}), 'Full screen, and it works offline'),
    el('button', {type: 'button', class: 'primary', 'aria-label': prompt ? null : 'How to add it', onclick: () => { if (prompt) void globalThis.PDFStudioInstall.install().then(() => card.remove()); else showInstallSteps(); }}, prompt ? 'Install' : 'How'),
    el('button', {type: 'button', class: 'install-close', 'aria-label': 'Not now', onclick: () => { try { localStorage.setItem(DISMISSED, '1'); } catch { /* private mode */ } card.remove(); }}, icon('close', 16)));
  return card;
}

// No iPhone browser lets a page add itself to the Home Screen, and the share sheet a page opens with
// navigator.share leaves that action out. So the card can only point at the browser's own buttons.
function shareStep() {
  const agent = navigator.userAgent, strong = text => el('strong', {text});
  if (!/Safari\//.test(agent)) return ['Open this page in ', strong('Safari'), ' first, then tap ', strong('Share'), ' there.'];
  if (/CriOS/.test(agent)) return ['Tap ', strong('Share'), ' at the top, in the address bar.'];
  const safari = /iPhone/.test(agent) && Number(agent.match(/Version\/(\d+)/)?.[1]);
  if (safari === 26) return ['Tap ', strong('•••'), ' next to the address, then ', strong('Share'), '. If you see Share already, tap that.'];
  if (safari > 26) return ['Tap the ', strong('page menu'), ' in Safari’s address bar, then ', strong('Share'), '. If you see Share already, tap that.'];
  return ['Tap ', strong('Share'), ' in your browser. If you do not see it, tap the ••• button first.'];
}

function showInstallSteps() {
  openSheet('Add Pagebrisk to your Home Screen', [], el('div', {},
    el('p', {class: 'install-why', text: 'iPhone only lets you add it from the browser’s own menu.'}),
    el('ol', {class: 'install-steps'},
      el('li', {}, icon('share'), el('span', {}, ...shareStep())),
      el('li', {}, icon('plus'), el('span', {}, 'Scroll down and tap ', el('strong', {text: 'Add to Home Screen'}), '. If it is missing, tap Edit Actions at the bottom.')),
      el('li', {}, icon('home'), el('span', {}, 'Tap ', el('strong', {text: 'Add'}), ', then open Pagebrisk from your Home Screen.')))));
}
