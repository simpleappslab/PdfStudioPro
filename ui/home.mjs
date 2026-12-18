// PDF Studio Pro: themes, the Home screen, recent files and the ⌘K command bar.
import {
  THEMES, SYSTEM_THEME, resolveTheme, isDarkTheme, dayKey, recordActiveDay, visibleStreak,
  nextMilestone, greeting, formatSize, relativeTime, mergeRecent, filterCommands,
} from './home-core.mjs';
import {openScanner} from './scanner.mjs';
import {openSigning} from './signing.mjs';
import {
  cloudReady, cloudEnabled, openRequest, openOfficeConvert, convertDroppedOffice, trackerSection, onTrackerChange, hasWaiting, OFFICE_ACCEPT,
} from './requests.mjs';

const app = document.getElementById('pdf-app');
const body = document.querySelector('.pdf-body');
const emptyState = document.getElementById('empty');
const compact = matchMedia('(max-width: 900px)');
const prefersDark = matchMedia('(prefers-color-scheme: dark)');
const THEME_KEY = 'pdfstudio.theme';
const STREAK_KEY = 'pdfstudio.streak';
const RECENT_KEY = 'pdfstudio.recent';
const ENGINE_THEME_KEY = 'allnote-pdf-theme';
const MAX_STORED_BYTES = 30 * 1024 * 1024;

const bridge = () => globalThis.PDFStudioBridge;
const read = key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } };

function el(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (name === 'text') node.textContent = value;
    else if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else if (value === true) node.setAttribute(name, '');
    else if (value !== false && value != null) node.setAttribute(name, value);
  }
  node.append(...children.filter(child => child != null && child !== false));
  return node;
}

const SVG = 'http://www.w3.org/2000/svg';
const GLYPHS = {
  home: 'M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1Z',
  edit: 'M4 20h4L19 9l-4-4L4 16Z',
  sign: 'M3 17c3-6 5 2 8-3s4 4 7 0M3 21h18',
  merge: 'M7 4v6a4 4 0 0 0 4 4h6M17 20v-6M14 11l3 3 3-3',
  scan: 'M4 8V4h4m8 0h4v4m0 8v4h-4M8 20H4v-4M4 12h16',
  convert: 'M7 7h11l-3-3M17 17H6l3 3',
  compress: 'M8 3v6H2m14 12v-6h6M2 9l7-7m13 13-7 7',
  compare: 'M9 4v16M15 4v16M4 8h5M15 16h5',
  batch: 'M4 6h12M4 12h16M4 18h9',
  sample: 'M6 3h8l4 4v14H6ZM9 13h6M9 17h4',
  search: 'M10.5 5a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11Zm4.5 10 4.5 4.5',
  upload: 'M12 16V4M6 10l6-6 6 6M4 20h16',
  close: 'M6 6l12 12M18 6 6 18',
  check: 'm5 12 5 5 9-10',
  certify: 'M7 10V7a5 5 0 0 1 10 0v3M5 10h14v11H5ZM12 14v3',
  send: 'M21 3 10 14M21 3l-7 18-4-7-7-4 18-7Z',
  office: 'M14 3H6v18h12V7ZM14 3v4h4M9 12l1.5 5L12 13l1.5 4L15 12',
  palette: 'M12 3a9 9 0 1 0 0 18c1 0 1.5-.8 1.2-1.7-.4-1.1.4-2.3 1.6-2.3H17a4 4 0 0 0 4-4c0-5-4-10-9-10ZM7.5 11h.01M10 7h.01M15 7h.01',
};
function icon(name, size = 20) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('workspace-icon');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', GLYPHS[name]);
  svg.append(path);
  return svg;
}

// ---- Themes ---------------------------------------------------------------

const themeButton = document.getElementById('theme');
let themePreference = read(THEME_KEY) ?? SYSTEM_THEME;

function applyTheme() {
  const id = resolveTheme(themePreference, prefersDark.matches);
  const dark = isDarkTheme(id);
  document.body.dataset.theme = id;
  document.body.toggleAttribute('data-dark', dark);
  themeButton.setAttribute('aria-pressed', String(dark));
  const name = THEMES.find(theme => theme.id === id).name;
  themeButton.setAttribute('aria-label', 'Theme: ' + name);
  themeButton.title = 'Theme: ' + name;
  try { localStorage.setItem(ENGINE_THEME_KEY, dark ? 'dark' : 'light'); } catch { /* private mode */ }
  for (const item of themeMenu.querySelectorAll('[data-theme-choice]')) {
    item.setAttribute('aria-checked', String(item.dataset.themeChoice === themePreference));
  }
  for (const swatch of document.querySelectorAll('.home-theme-swatches [data-theme-choice]')) {
    swatch.setAttribute('aria-pressed', String(swatch.dataset.themeChoice === themePreference));
  }
}

function setTheme(preference) {
  themePreference = preference;
  write(THEME_KEY, preference);
  applyTheme();
}

const themeChoices = [{id: SYSTEM_THEME, name: 'Match my device', note: 'Light or dark, as your device is set'}, ...THEMES];
const themeMenu = el('div', {id: 'theme-menu', role: 'menu', 'aria-label': 'Theme', hidden: true},
  ...themeChoices.map(theme => el('button', {
    type: 'button', role: 'menuitemradio', 'data-theme-choice': theme.id, 'aria-checked': 'false',
    onclick: () => { setTheme(theme.id); closeThemeMenu(true); },
  }, el('span', {class: 'theme-chip', 'data-chip': theme.id}), el('span', {}, el('strong', {text: theme.name}), el('small', {text: theme.note})))));
app.append(themeMenu);

function openThemeMenu() {
  const box = themeButton.getBoundingClientRect();
  themeMenu.style.top = Math.round(box.bottom + 8) + 'px';
  themeMenu.style.right = Math.max(8, Math.round(innerWidth - box.right)) + 'px';
  themeMenu.hidden = false;
  themeButton.setAttribute('aria-expanded', 'true');
  (themeMenu.querySelector('[aria-checked="true"]') || themeMenu.querySelector('button')).focus();
}
function closeThemeMenu(restoreFocus) {
  if (themeMenu.hidden) return;
  themeMenu.hidden = true;
  themeButton.setAttribute('aria-expanded', 'false');
  if (restoreFocus) themeButton.focus();
}
themeButton.setAttribute('aria-haspopup', 'menu');
themeButton.setAttribute('aria-expanded', 'false');
// The engine's own handler only toggles dark mode; the menu replaces it.
document.addEventListener('click', event => {
  if (event.target.closest('#theme')) {
    event.stopImmediatePropagation();
    event.preventDefault();
    if (themeMenu.hidden) openThemeMenu(); else closeThemeMenu(false);
  } else if (!event.target.closest('#theme-menu')) closeThemeMenu(false);
}, true);
themeMenu.addEventListener('keydown', event => {
  const items = [...themeMenu.querySelectorAll('button')];
  const index = items.indexOf(document.activeElement);
  if (event.key === 'ArrowDown') items[(index + 1) % items.length].focus();
  else if (event.key === 'ArrowUp') items[(index - 1 + items.length) % items.length].focus();
  else if (event.key === 'Escape') closeThemeMenu(true);
  else return;
  event.preventDefault();
  event.stopPropagation();
});
prefersDark.addEventListener('change', applyTheme);
applyTheme();

// ---- Streak ---------------------------------------------------------------

function markActive() {
  write(STREAK_KEY, recordActiveDay(read(STREAK_KEY), dayKey()));
}

// ---- Recent files (kept on this device only) ------------------------------

let database;
function openDatabase() {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('pdfstudio-home', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('files');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return database;
}
async function store(mode, action) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('files', mode);
    const request = action(transaction.objectStore('files'));
    transaction.oncomplete = () => resolve(request?.result);
    transaction.onerror = () => reject(transaction.error);
  });
}

async function rememberFile(file) {
  if (!file?.name) return;
  const entry = {name: file.name, size: file.size, opened: Date.now(), stored: file.size <= MAX_STORED_BYTES};
  const before = read(RECENT_KEY) || [];
  const after = mergeRecent(before, entry);
  write(RECENT_KEY, after);
  try {
    if (entry.stored) await store('readwrite', files => files.put(file, entry.name));
    const keep = new Set(after.map(item => item.name));
    for (const old of before) if (!keep.has(old.name)) await store('readwrite', files => files.delete(old.name));
  } catch { /* storage unavailable: the list still shows names */ }
}

async function forgetFile(name) {
  write(RECENT_KEY, (read(RECENT_KEY) || []).filter(item => item.name !== name));
  try { await store('readwrite', files => files.delete(name)); } catch { /* ignore */ }
  renderHome();
}

async function reopen(entry) {
  let blob;
  try { blob = await store('readonly', files => files.get(entry.name)); } catch { blob = null; }
  if (!blob) {
    bridge()?.status(entry.name + ' is no longer stored on this device. Choose it again to open it.');
    choosePdf();
    return;
  }
  bridge()?.open(new File([blob], entry.name, {type: 'application/pdf'}));
}

// ---- Actions --------------------------------------------------------------

let pending = null;
const click = selector => document.querySelector(selector)?.click();

function choosePdf() {
  document.getElementById('open').click();
}

function withDocument(action) {
  return () => {
    if (bridge()?.ready) {
      showHome(false);
      action();
    } else {
      pending = action;
      choosePdf();
    }
  };
}

function showToolsPanel() {
  if (compact.matches) {
    const tools = document.getElementById('mobile-tools');
    if (tools.getAttribute('aria-expanded') !== 'true') tools.click();
  } else app.removeAttribute('data-tools-hidden');
}

function revealDetails(target) {
  for (let node = target; node; node = node.parentElement?.closest('details')) {
    if (node.tagName === 'DETAILS') node.open = true;
  }
  target?.scrollIntoView({block: 'nearest'});
}

function openConvert() {
  showToolsPanel();
  const group = [...document.querySelectorAll('#pro-tools details > summary')]
    .find(summary => /convert/i.test(summary.textContent))?.parentElement;
  revealDetails(group || document.getElementById('pro-tools'));
  (group?.querySelector('button') || group?.querySelector('summary'))?.focus();
}

const ACTIONS = [
  {id: 'edit', label: 'Edit PDF', note: 'Text, images and pages', icon: 'edit', keywords: 'open modify text',
    run: withDocument(() => {})},
  {id: 'sign', label: 'Fill & sign', note: 'Fill forms and sign yourself', icon: 'sign', keywords: 'signature form',
    run: withDocument(() => { showToolsPanel(); click('[data-tool="signature"]:not([aria-pressed="true"])'); })},
  {id: 'certify', label: 'Sign with digital ID', note: 'Certificate seal, tamper-evident', icon: 'certify', keywords: 'certificate p12 pfx digital id pades seal',
    run: withDocument(() => openSigning())},
  {id: 'request', label: 'Request signatures', note: 'Send to others, track who signed', icon: 'send', keywords: 'esign e-signature send others envelope docusign', cloud: true,
    run: withDocument(() => openRequest())},
  {id: 'scan', label: 'Scan', note: 'Camera to clean PDF', icon: 'scan', keywords: 'camera photo receipt whiteboard document',
    run: () => openScanner()},
  {id: 'convert', label: 'Convert', note: 'PDF to Word, text or images', icon: 'convert', keywords: 'word docx export csv excel',
    run: withDocument(openConvert)},
  {id: 'office', label: 'Office to PDF', note: 'Word, Excel, PowerPoint', icon: 'office', keywords: 'docx xlsx pptx word excel powerpoint convert', cloud: true,
    run: () => { showHome(false); void openOfficeConvert(); }},
  {id: 'compress', label: 'Compress', note: 'Smaller for email', icon: 'compress', keywords: 'reduce size optimise optimize',
    run: withDocument(() => { showToolsPanel(); const select = document.getElementById('compression'); revealDetails(select); select?.focus(); })},
  {id: 'merge', label: 'Merge', note: 'Combine PDFs into one', icon: 'merge', keywords: 'combine join',
    run: () => { showHome(false); click('#merge'); }},
  {id: 'compare', label: 'Compare', note: 'Spot changes between versions', icon: 'compare', keywords: 'diff versions',
    run: withDocument(() => click('[data-op="compare"]'))},
];

const availableActions = () => ACTIONS.filter(action => !action.cloud || cloudEnabled);

function commands() {
  const ready = Boolean(bridge()?.ready);
  return [
    {label: 'Open a PDF', keywords: 'file browse', hint: 'Ctrl O', run: () => { showHome(false); choosePdf(); }},
    ...availableActions().map(action => ({label: action.label, keywords: action.keywords + ' ' + action.note, run: action.run})),
    {label: 'Batch', keywords: 'bulk many same change files', run: () => { showHome(false); click('#open-batch'); }},
    {label: 'Photos to PDF', keywords: 'images jpg png pictures', run: () => { showHome(false); click('#images'); }},
    {label: 'Go to Home', keywords: 'start today dashboard recent', run: () => showHome(true)},
    ready && {label: 'Save', keywords: 'download', run: () => click('[data-op="save"]')},
    ready && {label: 'Save as…', keywords: 'download export', run: () => click('[data-op="save-as"]')},
    ready && {label: 'Find text in this PDF', keywords: 'search', run: () => { showHome(false); click('#workspace-search'); document.getElementById('search')?.focus(); }},
    {label: 'Try the sample PDF', keywords: 'demo example', run: () => click('#workspace-sample')},
    {label: 'See Pro plans', keywords: 'upgrade pricing licence license', run: () => click('.pro-upgrade')},
    ...themeChoices.map(theme => ({label: 'Theme: ' + theme.name, keywords: 'appearance colour color mode ' + theme.note, run: () => setTheme(theme.id)})),
  ].filter(Boolean);
}

// ---- Home screen ----------------------------------------------------------

const homeButton = el('button', {id: 'workspace-home', type: 'button', 'aria-pressed': 'false', onclick: () => showHome(!app.hasAttribute('data-home'))},
  icon('home'), 'Home');
document.querySelector('.workspace-rail').prepend(homeButton);

const home = el('section', {id: 'home', 'aria-labelledby': 'home-title', hidden: true});
body.append(home);

function showHome(show) {
  const forced = !emptyState || !emptyState.hidden;
  const visible = show || forced;
  app.toggleAttribute('data-home', visible);
  home.hidden = !visible;
  homeButton.setAttribute('aria-pressed', String(visible));
  if (visible) renderHome();
}

function ring(current, goal) {
  const size = 104, stroke = 10, radius = (size - stroke) / 2, length = 2 * Math.PI * radius;
  const done = Math.min(current / goal, 1);
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('streak-ring');
  for (const [name, dash] of [['track', length], ['value', length * done]]) {
    const circle = document.createElementNS(SVG, 'circle');
    circle.setAttribute('cx', size / 2);
    circle.setAttribute('cy', size / 2);
    circle.setAttribute('r', radius);
    circle.setAttribute('stroke-width', stroke);
    circle.setAttribute('class', 'ring-' + name);
    if (name === 'value') {
      circle.setAttribute('stroke-dasharray', `${dash} ${length}`);
      circle.setAttribute('transform', `rotate(-90 ${size / 2} ${size / 2})`);
    }
    svg.append(circle);
  }
  return svg;
}

function renderHome() {
  if (home.hidden) return;
  const now = new Date();
  const recent = read(RECENT_KEY) || [];
  const streak = visibleStreak(read(STREAK_KEY), dayKey(now));
  const goal = nextMilestone(streak.current);
  const latest = recent[0];

  const heroText = streak.activeToday
    ? 'You worked on a document today. Come back tomorrow to make it ' + (streak.current + 1) + ' days in a row.'
    : streak.current
      ? 'Open or finish one document today to keep your ' + streak.current + '-day streak going.'
      : 'Open, sign or scan one document a day to start a streak.';

  const hero = el('section', {class: 'home-hero', 'aria-label': 'Today'},
    el('div', {class: 'home-hero-copy'},
      el('p', {class: 'home-date', text: now.toLocaleDateString(undefined, {weekday: 'long', day: 'numeric', month: 'long'})}),
      el('h2', {id: 'home-title', text: greeting(now.getHours())}),
      el('p', {text: heroText}),
      el('div', {class: 'home-hero-actions'},
        latest
          ? el('button', {type: 'button', class: 'hero-primary', onclick: () => reopen(latest)}, 'Continue ' + latest.name)
          : el('button', {type: 'button', class: 'hero-primary', onclick: choosePdf}, 'Open a PDF'),
        el('button', {type: 'button', class: 'hero-secondary', onclick: () => click('#workspace-sample')}, 'Try a sample'))),
    el('div', {class: 'home-streak', role: 'img', 'aria-label': streak.current + ' day streak. Best ' + Math.max(streak.best, streak.current) + ' days.'},
      el('div', {class: 'ring-wrap'}, ring(streak.current, goal),
        el('span', {class: 'ring-number', text: String(streak.current)}),
        el('span', {class: 'ring-label', text: streak.current === 1 ? 'day' : 'days'})),
      el('p', {text: streak.current ? (goal - streak.current) + ' to a ' + goal + '-day badge' : 'Your streak starts today'})));

  const command = el('button', {type: 'button', class: 'home-command', onclick: () => openPalette()},
    icon('search', 18), el('span', {text: 'Search actions or type a command: “sign”, “merge”, “dark”'}),
    el('kbd', {text: /Mac|iP(hone|ad)/.test(navigator.platform) ? '⌘K' : 'Ctrl K'}));

  const actions = el('section', {class: 'home-section', 'aria-labelledby': 'home-actions-title'},
    el('h3', {id: 'home-actions-title', text: 'Do something'}),
    el('div', {class: 'home-actions', 'data-count': String(availableActions().length)}, ...availableActions().map(action =>
      el('button', {type: 'button', class: 'home-action', 'data-action': action.id, onclick: action.run},
        icon(action.icon, 22), el('strong', {text: action.label}), el('span', {text: action.note})))));

  const files = el('section', {class: 'home-section', 'aria-labelledby': 'home-recent-title'},
    el('div', {class: 'home-section-head'},
      el('h3', {id: 'home-recent-title', text: 'Pick up where you left off'}),
      el('span', {text: 'Kept only on this device'})),
    el('div', {class: 'home-files'},
      ...recent.map(entry => el('div', {class: 'home-file'},
        el('button', {type: 'button', class: 'home-file-open', onclick: () => reopen(entry)},
          el('span', {class: 'home-file-thumb', 'aria-hidden': 'true'}, el('i'), el('i'), el('i'), el('i')),
          el('strong', {text: entry.name}),
          el('span', {text: relativeTime(entry.opened, now.getTime()) + ' · ' + formatSize(entry.size)})),
        el('button', {type: 'button', class: 'home-file-forget', 'aria-label': 'Remove ' + entry.name + ' from recent files', onclick: () => forgetFile(entry.name)}, icon('close', 16)))),
      el('button', {type: 'button', class: 'home-drop', onclick: choosePdf},
        icon('upload', 24), el('span', {text: recent.length ? 'Open another PDF' : 'Open a PDF or drop one here'}))));

  const themes = el('section', {class: 'home-section', 'aria-labelledby': 'home-theme-title'},
    el('h3', {id: 'home-theme-title', text: 'Theme'}),
    el('div', {class: 'home-theme-swatches', role: 'group', 'aria-labelledby': 'home-theme-title'},
      ...themeChoices.map(theme => el('button', {type: 'button', 'data-theme-choice': theme.id, 'aria-pressed': String(theme.id === themePreference), onclick: () => setTheme(theme.id)},
        el('span', {class: 'theme-chip', 'data-chip': theme.id}), theme.name))));

  const tracker = trackerSection(relativeTime);
  const sections = hasWaiting() ? [tracker, actions] : [actions, tracker];
  home.replaceChildren(el('div', {class: 'home-inner'}, command, hero, ...sections, files, themes));
}

new MutationObserver(() => showHome(!emptyState.hidden))
  .observe(emptyState, {attributes: true, attributeFilter: ['hidden']});

home.addEventListener('dragover', event => {
  if ([...event.dataTransfer.items].some(item => item.kind === 'file')) event.preventDefault();
});
home.addEventListener('drop', event => {
  const files = [...event.dataTransfer.files];
  const file = files.find(item => item.type === 'application/pdf' || /\.pdf$/i.test(item.name));
  const officeTypes = new RegExp('(' + OFFICE_ACCEPT.replace(/\./g, '\\.').replace(/,/g, '|') + ')$', 'i');
  const office = cloudEnabled && files.find(item => officeTypes.test(item.name));
  if (!file && !office) return;
  event.preventDefault();
  if (file) bridge()?.open(file);
  else void convertDroppedOffice(office);
});
onTrackerChange(() => renderHome());
cloudReady.then(enabled => { if (enabled) renderHome(); });

app.addEventListener('pdf-opened', ({detail}) => {
  markActive();
  void rememberFile(detail.file);
  showHome(false);
  const action = pending;
  pending = null;
  if (action) setTimeout(action, 0);
});
app.addEventListener('pdf-operation', ({detail}) => {
  if (detail.active === false && bridge()?.ready) markActive();
});
document.getElementById('files')?.addEventListener('cancel', () => { pending = null; });

// Leaving Home whenever someone uses the workspace around it.
for (const id of ['mobile-pages', 'mobile-tools', 'workspace-search']) {
  document.getElementById(id)?.addEventListener('click', () => { if (bridge()?.ready) showHome(false); });
}

// ---- Command bar ----------------------------------------------------------

const paletteInput = el('input', {type: 'search', 'aria-label': 'Search actions', placeholder: 'Type a command or search…', autocomplete: 'off', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'palette-list'});
const paletteList = el('ul', {id: 'palette-list', role: 'listbox', 'aria-label': 'Actions'});
const palette = el('dialog', {id: 'command-palette', 'aria-label': 'Command bar'},
  el('div', {class: 'palette-field'}, icon('search', 18), paletteInput, el('kbd', {text: 'Esc'})), paletteList);
app.append(palette);
let shown = [];
let selected = 0;

function renderPalette() {
  shown = filterCommands(commands(), paletteInput.value).slice(0, 12);
  selected = Math.min(selected, Math.max(shown.length - 1, 0));
  paletteList.replaceChildren(...(shown.length ? shown.map((command, index) => el('li', {
    id: 'palette-option-' + index, role: 'option', 'aria-selected': String(index === selected),
    onclick: () => runCommand(index), onpointermove: () => { if (selected !== index) { selected = index; renderPalette(); } },
  }, el('span', {text: command.label}), command.hint ? el('kbd', {text: command.hint}) : null))
    : [el('li', {class: 'palette-empty', text: 'No matching action'})]));
  paletteInput.setAttribute('aria-activedescendant', shown.length ? 'palette-option-' + selected : '');
  paletteList.querySelector('[aria-selected="true"]')?.scrollIntoView({block: 'nearest'});
}

function openPalette() {
  if (palette.open) return;
  paletteInput.value = '';
  selected = 0;
  renderPalette();
  palette.showModal();
  paletteInput.focus();
}

function runCommand(index) {
  const command = shown[index];
  if (!command) return;
  palette.close();
  command.run();
}

paletteInput.addEventListener('input', () => { selected = 0; renderPalette(); });
paletteInput.addEventListener('keydown', event => {
  if (event.key === 'ArrowDown') selected = (selected + 1) % Math.max(shown.length, 1);
  else if (event.key === 'ArrowUp') selected = (selected - 1 + shown.length) % Math.max(shown.length, 1);
  else if (event.key === 'Enter') { event.preventDefault(); runCommand(selected); return; }
  else return;
  event.preventDefault();
  renderPalette();
});
palette.addEventListener('click', event => { if (event.target === palette) palette.close(); });
window.addEventListener('keydown', event => {
  if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    if (palette.open) palette.close(); else openPalette();
  }
});

showHome(true);
