// Pagebrisk PDF: the frame around the document. Top bar, dock, tool menu and messages.
// It arranges the engine's own controls and never edits the PDF itself.
import {el, icon} from './icons.mjs';
import {canShare, shareDocument} from './touch.mjs';
import {accounts, openAccount} from './account.mjs';
import {drive, driveOpens, saveToDrive, openFromDrive} from './drive.mjs';
import {selling} from './plans.config.mjs';

const app = document.getElementById('pdf-app');
const byId = id => document.getElementById(id);
const bridge = () => globalThis.PDFStudioBridge;
const compact = matchMedia('(max-width: 900px)');
const click = selector => document.querySelector(selector)?.click();
const isApple = /Mac|iP(hone|ad|od)/.test(navigator.platform);
export const shortcut = key => (isApple ? '⌘' : 'Ctrl ') + key;

// ---- Tool menu --------------------------------------------------------------
// Each entry shows one of the panel's existing <details> on its own, or runs an action.

const TOOLS = [
  {id: 'markup', group: 'edit', label: 'Write, draw, highlight', note: 'Also shapes, images and notes', icon: 'highlight', run: () => openMarkup(), keywords: 'mark up annotate comment text pen shapes image note'},
  {id: 'existing', group: 'edit', label: 'Change existing text', note: 'Tap a word or number to fix it', icon: 'edit', run: () => openMarkup('textedit'), keywords: 'replace typo correct edit'},
  {id: 'watermark', group: 'edit', label: 'Watermark', note: 'The same words across pages', icon: 'text', target: () => byId('annotation'), keywords: 'confidential draft coordinates'},
  {id: 'numbers', group: 'edit', label: 'Page numbers and headers', note: 'Also Bates numbering', icon: 'number', target: () => byId('pro-numbering'), pro: true, keywords: 'footer bates'},
  {id: 'stamps', group: 'edit', label: 'Stamps', note: 'Approved, Paid, Draft or your own', icon: 'stamp', target: () => byId('pro-stamps'), pro: true, keywords: 'approved confidential'},

  {id: 'signature', group: 'sign', label: 'Add your signature', note: 'Draw, type or use a picture', icon: 'sign', run: () => { closePanel(); void globalThis.PDFStudioEditor?.sign(); }, keywords: 'signature sign initials'},
  {id: 'forms', group: 'sign', label: 'Form tools', note: 'Add fields, import or export answers', icon: 'form', target: () => byId('forms'), keywords: 'acroform fields fill flatten'},

  {id: 'organizer', group: 'pages', label: 'Organize pages', note: 'Reorder, rotate, delete, extract', icon: 'pages', run: () => { closePanel(); globalThis.PDFStudioOrganizer?.open(); }, keywords: 'move thumbnails sort'},
  {id: 'organize', group: 'pages', label: 'Split or extract by number', note: 'For example 1, 3-5', icon: 'number', target: () => byId('range'), keywords: 'organize remove'},
  {id: 'pro-pages', group: 'pages', label: 'Insert, duplicate, crop', note: 'Add a blank page or trim edges', icon: 'crop', target: () => byId('pro-pages'), pro: true, keywords: 'blank margin'},
  {id: 'bookmarks', group: 'pages', label: 'Bookmarks', note: 'Jump points inside the PDF', icon: 'bookmark', target: () => byId('bookmarks'), keywords: 'outline contents'},

  {id: 'convert', group: 'convert', label: 'PDF to Word or Excel', note: 'Editable text and tables', icon: 'convert', target: () => byId('pro-convert'), pro: true, keywords: 'docx csv export'},
  {id: 'export', group: 'convert', label: 'Page image or plain text', note: 'PNG, JPEG or TXT', icon: 'image', target: () => document.querySelector('[data-op="png"]'), keywords: 'picture export'},
  {id: 'ocr', group: 'convert', label: 'Read scanned text', note: 'Make a scan searchable', icon: 'scan', target: () => byId('intelligence'), title: 'Scanned text and redaction', keywords: 'ocr recognize'},

  {id: 'compress', group: 'protect', label: 'Compress', note: 'Smaller for email', icon: 'compress', target: () => byId('compression'), title: 'Compress and password', keywords: 'reduce size'},
  {id: 'password', group: 'protect', label: 'Password', note: 'Lock or unlock this PDF', icon: 'lock', target: () => byId('compression'), title: 'Compress and password', keywords: 'protect encrypt unlock'},
  {id: 'redact', group: 'protect', label: 'Redact', note: 'Permanently black out private text', icon: 'redact', target: () => byId('intelligence'), title: 'Scanned text and redaction', keywords: 'hide sensitive'},
  {id: 'properties', group: 'protect', label: 'Document details', note: 'Title, author, hidden data', icon: 'info', target: () => byId('properties'), keywords: 'metadata properties'},
];
const GROUPS = [
  ['edit', 'Edit'], ['sign', 'Fill and sign'], ['pages', 'Pages'], ['convert', 'Convert'], ['protect', 'Shrink and protect'],
];

const panel = byId('document-tools');
const toolsTab = byId('mobile-tools');
const heading = panel.querySelector('.panel-heading');
const backButton = el('button', {type: 'button', class: 'tools-back', 'aria-label': 'All tools', hidden: true, onclick: () => showMenu(true)}, icon('back'));
const toolsHead = el('div', {class: 'tools-head'}, backButton);
heading.before(toolsHead);
toolsHead.append(heading);
heading.textContent = 'Tools';
const menu = el('div', {class: 'tools-menu'});
toolsHead.after(menu);
let lastRow = null;

/** Lets other modules add entries, such as the digital ID and signature requests. */
export function addTools(entries) {
  TOOLS.push(...entries);
  renderMenu();
}

function renderMenu() {
  menu.replaceChildren(...GROUPS.map(([id, label]) => el('section', {'data-group': id, 'aria-labelledby': 'tools-' + id},
    el('h3', {id: 'tools-' + id, text: label}),
    ...TOOLS.filter(tool => tool.group === id && (tool.target ? tool.target() : true)).map(tool =>
      el('button', {type: 'button', class: 'tool-row', 'data-tool-entry': tool.id, onclick: event => { lastRow = event.currentTarget; openTool(tool.id); }},
        icon(tool.icon),
        el('span', {}, el('strong', {}, tool.label, tool.pro && selling ? el('span', {class: 'pro-badge', text: 'Pro'}) : null), el('small', {text: tool.note})),
        icon('next', 16))))));
  for (const row of menu.querySelectorAll('.tool-row')) if (row.lastChild.matches('svg')) row.lastChild.classList.add('tool-row-go');
}

const panelVisible = () => compact.matches ? app.dataset.panel === 'tools' : !app.hasAttribute('data-tools-hidden');
function showPanel() {
  if (panelVisible()) return;
  if (compact.matches) click('#mobile-tools');
  else {
    app.removeAttribute('data-tools-hidden');
    toolsTab.setAttribute('aria-expanded', 'true');
  }
}

function closePanel() {
  if (compact.matches && app.dataset.panel) click(app.dataset.panel === 'pages' ? '#mobile-pages' : '#mobile-tools');
}

/** Shows the on-page tools. On a phone they sit above the dock only while they are in use. */
export function openMarkup(tool = '') {
  closePanel();
  app.setAttribute('data-markup', '');
  if (tool) globalThis.PDFStudioEditor?.setTool(tool);
  syncDock();
}
function closeMarkup() {
  app.removeAttribute('data-markup');
  globalThis.PDFStudioEditor?.setTool('select');
  syncDock();
}

function clearCurrent() {
  for (const node of panel.querySelectorAll('[data-tool-path], [data-tool-current]')) {
    node.removeAttribute('data-tool-path');
    node.removeAttribute('data-tool-current');
  }
}

function showMenu(restoreFocus = false, group = '') {
  clearCurrent();
  panel.dataset.view = 'menu';
  if (group) panel.dataset.group = group; else delete panel.dataset.group;
  heading.textContent = group ? GROUPS.find(([id]) => id === group)[1] : 'Tools';
  backButton.hidden = !group;
  panel.scrollTop = 0;
  if (restoreFocus) (lastRow?.isConnected ? lastRow : heading).focus({preventScroll: false});
  syncDock();
}

/** Opens one group of the menu, for example everything about signing. */
export function openGroup(group) {
  showPanel();
  showMenu(false, group);
}

/** Opens a tool by id. Everything else in the panel steps out of the way. */
export function openTool(id) {
  const tool = TOOLS.find(item => item.id === id);
  if (!tool) return;
  const target = tool.target?.();
  if (target) {
    showPanel();
    clearCurrent();
    const current = target.closest('details');
    for (let node = current; node && node !== panel; node = node.parentElement?.closest('details')) {
      node.open = true;
      node.setAttribute('data-tool-path', '');
    }
    current?.setAttribute('data-tool-current', '');
    panel.dataset.view = 'tool';
    panel.dataset.tool = id;
    delete panel.dataset.group;
    heading.textContent = tool.title || tool.label;
    backButton.hidden = false;
    panel.scrollTop = 0;
    if (!compact.matches) backButton.focus({preventScroll: true});
  }
  tool.run?.();
  syncDock();
}

export const toolCommands = () => TOOLS;

// ---- Dock --------------------------------------------------------------------

const rail = document.querySelector('.workspace-rail');
const dockButton = (id, glyph, label, onclick) => el('button', {type: 'button', id, 'aria-pressed': 'false', onclick}, icon(glyph), label);
const markupTab = dockButton('dock-markup', 'highlight', 'Mark up', () => app.hasAttribute('data-markup') ? closeMarkup() : openMarkup());
const signTab = dockButton('dock-sign', 'sign', 'Sign', () => { if (panelVisible() && panel.dataset.group === 'sign') toolsTab.click(); else openGroup('sign'); });
byId('mobile-pages').after(markupTab, signTab);
rail.append(toolsTab);
toolsTab.querySelector('svg').replaceWith(icon('tools'));

// The Tools tab always leads back to the full menu first; a second press closes the panel.
document.addEventListener('click', event => {
  if (!event.isTrusted || !event.target.closest?.('#mobile-tools')) return;
  if (panelVisible() && (panel.dataset.view !== 'menu' || panel.dataset.group)) {
    event.stopImmediatePropagation();
    showMenu();
  } else if (!panelVisible()) showMenu();
}, true);

function syncDock() {
  const visible = panelVisible();
  const markup = !(compact.matches && app.dataset.panel) && app.hasAttribute('data-markup');
  const sign = visible && (panel.dataset.group === 'sign' || (panel.dataset.view === 'tool' && panel.dataset.tool === 'forms'));
  markupTab.setAttribute('aria-pressed', String(markup));
  signTab.setAttribute('aria-pressed', String(sign));
  toolsTab.toggleAttribute('data-quiet', sign);
}
new MutationObserver(syncDock).observe(app, {attributes: true, attributeFilter: ['data-panel', 'data-tools-hidden']});

// Tapping the page puts an open sheet away, as people expect on a phone.
byId('paper').addEventListener('pointerdown', event => {
  if (!compact.matches || !app.dataset.panel) return;
  event.preventDefault();
  event.stopPropagation();
  click(app.dataset.panel === 'pages' ? '#mobile-pages' : '#mobile-tools');
}, true);

// ---- Top bar -------------------------------------------------------------------

const header = document.querySelector('.studio-header');
const titleText = el('strong', {id: 'shell-title'});
const stateText = el('span', {id: 'shell-state'});
const homeLink = el('button', {type: 'button', id: 'shell-home', 'aria-label': 'Home', title: 'Home', onclick: () => click('#workspace-home')}, icon('back'));
const undo = document.querySelector('.studio-toolbar [data-op="undo"]');
const redo = document.querySelector('.studio-toolbar [data-op="redo"]');
const saveButton = el('button', {type: 'button', id: 'shell-save', class: 'primary', onclick: save}, 'Save');
const moreButton = el('button', {type: 'button', id: 'shell-more', 'aria-label': 'More', title: 'More', 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => toggleMore()}, icon('more'));
const commandButton = el('button', {type: 'button', id: 'shell-command', onclick: () => app.dispatchEvent(new CustomEvent('open-command-bar'))},
  icon('search', 16), el('span', {text: 'Search tools and files'}), el('kbd', {text: shortcut('K')}));
header.querySelector('h1').after(el('div', {class: 'shell-document'}, titleText, stateText), commandButton,
  el('div', {class: 'shell-history'}, undo, redo));
header.append(saveButton, moreButton);
header.prepend(homeLink);

// Save goes back to the same file when the browser allows it, and saves a copy when it does not.
function save() {
  const direct = document.querySelector('[data-op="save"]');
  if (direct && !direct.disabled) direct.click(); else click('[data-op="save-as"]');
}

const moreItems = [
  ['open', 'Open another PDF', () => click('#open')],
  ['open', 'Open from Google Drive', () => openFromDrive(), 'menu-drive-open'],
  ['share', 'Share', () => void shareDocument(), 'menu-share'],
  ['save', 'Save a copy', () => click('[data-op="save-as"]'), 'menu-copy'],
  ['upload', 'Save to Google Drive', () => void saveToDrive(), 'menu-drive'],
  ['print', 'Print', () => globalThis.PDFStudioPrint?.()],
  ['pages', 'Organize pages', () => globalThis.PDFStudioOrganizer?.open()],
  ['merge', 'Merge PDFs', () => click('#merge')],
  ['compare', 'Compare with another PDF', () => click('[data-op="compare"]')],
  ['batch', 'Process many files', () => click('#open-batch')],
  ['palette', 'Theme', () => app.dispatchEvent(new CustomEvent('open-theme-menu', {detail: moreButton}))],
  ['person', 'Account', () => openAccount(), 'menu-account'],
  ['keyboard', 'Keyboard shortcuts', () => globalThis.PDFStudioShortcuts?.(), 'menu-shortcuts'],
  ['save', 'Install app', () => void globalThis.PDFStudioInstall?.install(), 'menu-install'],
];
const moreMenu = el('div', {id: 'shell-menu', class: 'shell-popover', role: 'menu', 'aria-label': 'More', hidden: true},
  ...moreItems.map(([glyph, label, run, name]) => el('button', {type: 'button', role: 'menuitem', class: name, hidden: ['menu-install', 'menu-drive', 'menu-drive-open', 'menu-account'].includes(name), onclick: () => { toggleMore(false); run(); }}, icon(glyph), label)));
app.append(moreMenu);
moreMenu.querySelector('.menu-share').hidden = !canShare();
void accounts.then(on => { moreMenu.querySelector('.menu-account').hidden = !on; });
void drive.then(on => { moreMenu.querySelector('.menu-drive').hidden = !on; moreMenu.querySelector('.menu-drive-open').hidden = !driveOpens(); });
// In the phone app, Save already keeps the file on the phone and Share sends a copy anywhere.
moreMenu.querySelector('.menu-copy').hidden = Boolean(globalThis.PDFStudioNative);
app.addEventListener('pdf-installable', () => { moreMenu.querySelector('.menu-install').hidden = false; });

function toggleMore(show = moreMenu.hidden, restoreFocus = false) {
  if (show) {
    const box = moreButton.getBoundingClientRect();
    moreMenu.style.top = Math.round(box.bottom + 6) + 'px';
    moreMenu.style.right = Math.max(8, Math.round(innerWidth - box.right)) + 'px';
  }
  moreMenu.hidden = !show;
  moreButton.setAttribute('aria-expanded', String(show));
  if (show) moreMenu.querySelector('button').focus();
  else if (restoreFocus) moreButton.focus();
}
document.addEventListener('pointerdown', event => {
  if (!moreMenu.hidden && !event.target.closest('#shell-menu, #shell-more')) toggleMore(false);
}, true);
moreMenu.addEventListener('keydown', event => {
  const items = [...moreMenu.querySelectorAll('button')].filter(item => item.offsetParent !== null);
  const index = items.indexOf(document.activeElement);
  if (event.key === 'ArrowDown') items[(index + 1) % items.length].focus();
  else if (event.key === 'ArrowUp') items[(index - 1 + items.length) % items.length].focus();
  else if (event.key === 'Escape') toggleMore(false, true);
  else return;
  event.preventDefault();
  event.stopPropagation();
});

const stateSource = byId('document-state');
function syncTitle() {
  const studio = bridge();
  const ready = Boolean(studio?.ready);
  app.toggleAttribute('data-document', ready);
  if (!ready) return;
  const unsaved = /unsaved/i.test(stateSource.textContent);
  titleText.textContent = studio.name;
  titleText.title = studio.name;
  stateText.textContent = stateSource.textContent || studio.viewer.numPages + (studio.viewer.numPages === 1 ? ' page' : ' pages');
  saveButton.toggleAttribute('data-unsaved', unsaved);
  saveButton.disabled = studio.busy;
}
new MutationObserver(syncTitle).observe(stateSource, {childList: true, characterData: true, subtree: true});

// ---- Messages ------------------------------------------------------------------
// The engine writes to one status line. People see it as a short message above the dock,
// with a one-tap Undo when the document changed. Screen readers keep using the status line.

const toastText = el('span', {'aria-hidden': 'true'});
const toastUndo = el('button', {type: 'button', hidden: true, onclick: () => { hideToast(); undo.click(); }}, 'Undo');
const toast = el('div', {id: 'shell-toast', hidden: true}, el('i', {class: 'toast-spinner', 'aria-hidden': 'true'}), toastText, toastUndo);
app.append(toast);
const statusLine = byId('status');
const QUIET = /^(Ready|Page \d+ of \d+)$|· \d+ pages?$/;
const coarse = matchMedia('(pointer: coarse)');
let toastTimer = 0;
let dataBefore = null;
let failed = false;
let undoing = false;

function hideToast() {
  clearTimeout(toastTimer);
  toast.hidden = true;
}
// Once someone starts on the page, the hint has done its job.
byId('paper').addEventListener('pointerdown', () => { if (!bridge()?.busy) hideToast(); });
function showToast(message, {busy = false, canUndo = false} = {}) {
  clearTimeout(toastTimer);
  toastText.textContent = coarse.matches ? message.replace(/^Click\b/, 'Tap') : message;
  toastUndo.hidden = !canUndo;
  toast.toggleAttribute('data-busy', busy);
  toast.hidden = false;
  if (!busy) toastTimer = setTimeout(hideToast, Math.max(canUndo ? 6000 : 3500, message.length * 65));
}

new MutationObserver(() => {
  const message = statusLine.textContent.trim();
  if (!message || QUIET.test(message)) { if (!bridge()?.busy) hideToast(); return; }
  showToast(message, {busy: Boolean(bridge()?.busy)});
}).observe(statusLine, {childList: true, characterData: true, subtree: true});

for (const button of [undo, redo]) button.addEventListener('click', () => { undoing = true; }, true);
let statusBefore = '';
app.addEventListener('pdf-operation', ({detail}) => {
  const studio = bridge();
  if (detail.active) {
    failed = false;
    dataBefore = studio?.ready ? studio.data : null;
    statusBefore = statusLine.textContent;
  } else if (detail.error) {
    failed = true;
  } else {
    // Status text changes reach the observer after this event, so settle on the next task.
    const changed = Boolean(dataBefore && studio?.ready && studio.data !== dataBefore && !undoing && !undo.disabled);
    undoing = false;
    dataBefore = null;
    setTimeout(() => {
      const message = statusLine.textContent.trim();
      if (failed || message === statusBefore.trim() || QUIET.test(message)) { if (!bridge()?.busy) hideToast(); }
      else showToast(message, {canUndo: changed});
    }, 0);
  }
  syncTitle();
});

showMenu();
renderMenu();
syncTitle();
globalThis.PDFStudioShell = Object.freeze({openTool, openGroup, openMarkup, addTools, showMenu});
