// Pagebrisk PDF: themes, the Home screen, recent files and the ⌘K command bar.
import {
  THEMES, SYSTEM_THEME, resolveTheme, isDarkTheme, dayKey, recordActiveDay, visibleStreak,
  nextMilestone, greeting, formatSize, relativeTime, mergeRecent, recentKey, filterCommands,
} from './home-core.mjs';
import {el, icon} from './icons.mjs';
import {openTool, openGroup, addTools, toolCommands, shortcut} from './shell.mjs';
import {selling} from './plans.config.mjs';
import {drive, driveReady, driveOpens, saveToDrive, openFromDrive} from './drive.mjs';
import {openScanner} from './scanner.mjs';
import {openSigning} from './signing.mjs';
import {openSheet, touchRow, shareFiles, canShare, installCard} from './touch.mjs';
import {
  cloudReady, cloud, openRequest, openOfficeConvert, convertDroppedOffice, trackerSection, onTrackerChange, hasWaiting, OFFICE_ACCEPT,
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

// ---- Themes ---------------------------------------------------------------

const themeButton = document.getElementById('theme');
let themePreference = read(THEME_KEY) ?? SYSTEM_THEME;

function applyTheme() {
  const id = resolveTheme(themePreference, prefersDark.matches);
  const dark = isDarkTheme(id);
  document.body.dataset.theme = id;
  document.body.toggleAttribute('data-dark', dark);
  themeButton.setAttribute('aria-pressed', String(dark));
  // The phone's status bar takes the colour of the top bar.
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(document.body).getPropertyValue('--bg').trim() || '#4f46d6');
  const name = THEMES.find(theme => theme.id === id).name;
  themeButton.setAttribute('aria-label', 'Theme: ' + name);
  themeButton.title = 'Theme: ' + name;
  try { localStorage.setItem(ENGINE_THEME_KEY, dark ? 'dark' : 'light'); } catch { /* private mode */ }
  for (const item of themeMenu.querySelectorAll('[data-theme-choice]')) {
    item.setAttribute('aria-checked', String(item.dataset.themeChoice === themePreference));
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

function openThemeMenu(anchor = themeButton) {
  const box = anchor.getBoundingClientRect();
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
// It opens a list of themes, so it shows a palette rather than a light/dark switch.
themeButton.replaceChildren(icon('palette'));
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
app.addEventListener('open-theme-menu', ({detail}) => openThemeMenu(detail));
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

async function rememberFile(file, path) {
  if (!file?.name) return;
  const entry = {name: file.name, size: file.size, opened: Date.now(), stored: file.size <= MAX_STORED_BYTES, ...(path ? {path} : null)};
  const before = read(RECENT_KEY) || [];
  const after = mergeRecent(before, entry);
  write(RECENT_KEY, after);
  try {
    if (entry.stored) {
      // Bytes rather than the File itself: private Safari windows refuse to store a File.
      const bytes = await file.arrayBuffer();
      await store('readwrite', files => files.put(bytes, recentKey(entry)));
    }
    const keep = new Set(after.map(recentKey));
    for (const old of before) if (!keep.has(recentKey(old))) await dropStored(recentKey(old));
  } catch { /* storage unavailable: the list still shows names */ }
}

const PREVIEW = 'preview:';
const dropStored = async key => {
  await store('readwrite', files => files.delete(key));
  await store('readwrite', files => files.delete(PREVIEW + key));
};

/** Keeps a small picture of page 1 for Home. Password-protected files never get one. */
async function rememberPreview(key) {
  const studio = bridge();
  try {
    if (studio.encrypted) { await store('readwrite', files => files.delete(PREVIEW + key)); return; }
    const page = await studio.viewer.getPage(1);
    const natural = page.getViewport({scale: 1});
    const viewport = page.getViewport({scale: 360 / Math.max(natural.width, natural.height)});
    const canvas = el('canvas', {width: Math.ceil(viewport.width), height: Math.ceil(viewport.height)});
    const canvasContext = canvas.getContext('2d');
    canvasContext.fillStyle = '#fff';
    canvasContext.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({canvasContext, viewport}).promise;
    await store('readwrite', files => files.put(canvas.toDataURL('image/jpeg', .8), PREVIEW + key));
    renderHome();
  } catch { /* the file icon stands in for the preview */ }
}

function preview(entry) {
  const frame = el('span', {class: 'file-preview', 'aria-hidden': 'true'}, icon('file', 26));
  store('readonly', files => files.get(PREVIEW + recentKey(entry))).then(source => {
    if (typeof source === 'string') frame.replaceChildren(el('img', {src: source, alt: ''}));
  }).catch(() => {});
  return frame;
}

async function forgetFile(entry) {
  const key = recentKey(entry);
  write(RECENT_KEY, (read(RECENT_KEY) || []).filter(item => recentKey(item) !== key));
  renderHome();
  try { await dropStored(key); } catch { /* ignore */ }
}

let openKey = '';
const isOpen = entry => Boolean(bridge()?.ready) && recentKey(entry) === openKey;

async function reopen(entry) {
  // Already on screen: go back to it instead of loading it again over unsaved changes.
  if (isOpen(entry)) { showHome(false); return; }
  let blob;
  try { blob = await store('readonly', files => files.get(recentKey(entry))); } catch { blob = null; }
  if (!blob) {
    bridge()?.status(entry.name + ' is no longer stored on this device. Choose it again to open it.');
    choosePdf();
    return;
  }
  const file = new File([blob], entry.name, {type: 'application/pdf'});
  // The phone app saves back over the copy it made earlier.
  file.savedPath = entry.path;
  bridge()?.open(file);
}

async function shareRecent(entry) {
  try {
    const bytes = await store('readonly', files => files.get(recentKey(entry)));
    if (!bytes) throw Error('missing');
    await shareFiles([new File([bytes], entry.name, {type: 'application/pdf'})]);
  } catch (error) { if (error.name !== 'AbortError') bridge()?.status('Could not share ' + entry.name + '.'); }
}
const fileChoices = entry => openSheet(entry.name, [
  ['open', 'Open', () => reopen(entry)],
  ...(canShare() && entry.stored ? [['share', 'Share', () => void shareRecent(entry)]] : []),
  ['trash', 'Remove from recent files', () => forgetFile(entry), 'danger'],
]);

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

const ACTIONS = [
  {id: 'edit', label: 'Edit PDF', note: 'Text, images and pages', icon: 'edit', keywords: 'open modify text',
    run: withDocument(() => openTool('existing'))},
  {id: 'sign', label: 'Fill & sign', note: 'Fill forms and sign yourself', icon: 'sign', keywords: 'signature form',
    run: withDocument(() => openGroup('sign'))},
  {id: 'certify', label: 'Digital ID',  note: 'Seal with a certificate', icon: 'certify', keywords: 'sign with certificate p12 pfx digital id pades seal',
    run: withDocument(() => openSigning())},
  {id: 'request', label: 'Get signatures', note: 'Send to others, track who signed', icon: 'send', keywords: 'request esign e-signature send others envelope docusign', cloud: 'requests',
    run: withDocument(() => openRequest())},
  {id: 'scan', label: 'Scan', note: 'Camera to clean PDF', icon: 'scan', keywords: 'camera photo receipt whiteboard document',
    run: () => openScanner()},
  {id: 'drive', label: 'Google Drive', note: 'Open a PDF from your Drive', icon: 'open', keywords: 'open from cloud online', when: driveOpens,
    run: () => openFromDrive()},
  {id: 'convert', label: 'Convert', note: 'PDF to Word, text or images', icon: 'convert', keywords: 'word docx export csv excel',
    run: withDocument(() => openTool('convert'))},
  {id: 'office', label: 'Office to PDF', note: 'Word, Excel, PowerPoint', icon: 'office', keywords: 'docx xlsx pptx word excel powerpoint convert', cloud: 'office',
    run: () => { showHome(false); void openOfficeConvert(); }},
  {id: 'compress', label: 'Compress', note: 'Smaller for email', icon: 'compress', keywords: 'reduce size optimise optimize',
    run: withDocument(() => openTool('compress'))},
  {id: 'merge', label: 'Merge', note: 'Combine PDFs into one', icon: 'merge', keywords: 'combine join',
    run: () => { showHome(false); click('#merge'); }},
  {id: 'compare', label: 'Compare', note: 'Spot changes between versions', icon: 'compare', keywords: 'diff versions',
    run: withDocument(() => click('[data-op="compare"]'))},
];

// Signing others in and certificates live in their own modules, so they join the tool menu here.
const joinToolMenu = ids => addTools(ACTIONS.filter(action => ids.includes(action.id)).map(({id, label, note, icon: glyph, keywords, run}) =>
  ({id, group: 'sign', label: id === 'certify' ? 'Sign with a digital ID' : 'Get signatures from others', note, icon: glyph, keywords, run})));
joinToolMenu(['certify']);

const availableActions = () => ACTIONS.filter(action => (!action.cloud || cloud[action.cloud]) && (!action.when || action.when()));

function commands() {
  const ready = Boolean(bridge()?.ready);
  const home = availableActions().map(action => ({label: action.label, note: action.note, icon: action.icon, keywords: action.keywords + ' ' + action.note, run: action.run}));
  const taken = new Set(availableActions().map(action => action.id).concat('convert', 'compress'));
  return [
    {label: 'Open a PDF', note: 'Choose a file', icon: 'open', keywords: 'file browse', run: choosePdf},
    ready && {label: 'Save', note: 'Keep your changes', icon: 'save', keywords: 'download', run: () => click('#shell-save')},
    ready && {label: 'Find text in this PDF', note: 'Search every page', icon: 'search', keywords: 'search', run: () => { showHome(false); if (!app.hasAttribute('data-search')) click('#workspace-search'); document.getElementById('search')?.focus(); }},
    ...home,
    ...(read(RECENT_KEY) || []).map(entry => ({label: entry.name, note: 'Recent file', icon: 'file', keywords: 'recent open', run: () => reopen(entry)})),
    ...toolCommands().filter(tool => !taken.has(tool.id)).map(tool => ({label: tool.label, note: tool.note, icon: tool.icon, keywords: tool.keywords + ' ' + tool.note, run: withDocument(() => openTool(tool.id))})),
    {label: 'Process many files', note: 'The same change on up to 30 PDFs', icon: 'batch', keywords: 'bulk batch same change', run: () => { showHome(false); click('#open-batch'); }},
    {label: 'Photos to PDF', note: 'JPG or PNG', icon: 'image', keywords: 'images jpg png pictures', run: () => { showHome(false); click('#images'); }},
    ready && {label: 'Save a copy', note: 'Choose a name or place', icon: 'save', keywords: 'download export save as', run: () => click('[data-op="save-as"]')},
    ready && driveReady() && {label: 'Save to Google Drive', note: 'In your own Drive', icon: 'upload', keywords: 'cloud backup online google', run: () => void saveToDrive()},
    ready && {label: 'Print', note: 'Paper or PDF printer', icon: 'print', keywords: 'printer paper', run: () => { showHome(false); globalThis.PDFStudioPrint?.(); }},
    {label: 'Go to Home', icon: 'home', keywords: 'start today dashboard recent', run: () => showHome(true)},
    {label: 'Try the sample PDF', icon: 'sample', keywords: 'demo example', run: () => click('#workspace-sample')},
    selling && {label: 'See Pro plans', icon: 'plus', keywords: 'upgrade pricing licence license', run: () => click('.pro-upgrade')},
    ...themeChoices.map(theme => ({label: 'Theme: ' + theme.name, note: theme.note, icon: 'palette', keywords: 'appearance colour color mode', run: () => setTheme(theme.id)})),
  ].filter(Boolean);
}

// ---- Home screen ----------------------------------------------------------

const homeButton = el('button', {id: 'workspace-home', type: 'button', 'aria-pressed': 'false', onclick: () => {
  // Pressing Home while already there goes back to the top, as tab bars do.
  if (app.hasAttribute('data-home')) home.scrollTo({top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
  else showHome(true);
}},
  icon('home'), 'Home');
const rail = document.querySelector('.workspace-rail');
const homeOnly = (glyph, label, onclick) => el('button', {type: 'button', class: 'dock-home', onclick}, icon(glyph), label);
rail.prepend(homeButton, homeOnly('open', 'Open', choosePdf), homeOnly('scan', 'Scan', () => openScanner()), homeOnly('search', 'Search', () => openPalette()));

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
  const size = 60, stroke = 6, radius = (size - stroke) / 2, length = 2 * Math.PI * radius;
  const done = Math.min(current / goal, 1);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('streak-ring');
  for (const [name, dash] of [['track', length], ['value', length * done]]) {
    const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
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

function fileRow(entry, row) {
  touchRow(row, {hold: () => fileChoices(entry), remove: () => forgetFile(entry)});
  return row;
}

const SHORT_LIST = 2;
let allRecent = false;

/** Phones put recent files above the tools and leave out what the dock or the top card already offers. */
function renderHome() {
  if (home.hidden) return;
  const phone = compact.matches;
  const now = new Date();
  const recent = read(RECENT_KEY) || [];
  const streak = visibleStreak(read(STREAK_KEY), dayKey(now));
  const goal = nextMilestone(streak.current);
  const latest = recent[0];

  const open = latest && isOpen(latest);
  const goalText = streak.activeToday ? 'Done for today. ' + (goal - streak.current) + ' more to reach ' + goal + ' days'
    : 'Work on a PDF today to keep it going';
  const streakCard = streak.current ? el('div', {class: 'home-streak'},
    el('div', {class: 'ring-wrap', 'aria-hidden': 'true'}, ring(streak.current, goal), el('span', {class: 'ring-number', text: String(streak.current)})),
    el('p', {}, el('strong', {text: streak.current + '-day streak'}), goalText)) : null;

  const hero = el('section', {class: 'home-hero', 'aria-labelledby': 'home-title', 'data-continue': latest ? true : null},
    latest ? el('button', {type: 'button', class: 'hero-preview', tabindex: '-1', 'aria-hidden': 'true', onclick: () => reopen(latest)}, preview(latest)) : null,
    el('div', {class: 'home-hero-copy'},
      el('h2', {id: 'home-title', text: greeting(now.getHours())}),
      latest
        ? el('p', {}, el('strong', {class: 'hero-file', text: latest.name}), open ? 'Open now' : 'Opened ' + relativeTime(latest.opened, now.getTime()).replace(/^[JY]/, letter => letter.toLowerCase()))
        : el('p', {text: 'Edit, sign, scan and convert PDFs. Your files stay on this device.'}),
      el('div', {class: 'home-hero-actions'},
        latest
          ? el('button', {type: 'button', class: 'hero-primary', onclick: () => reopen(latest)}, open ? 'Back to PDF' : 'Continue')
          : el('button', {type: 'button', class: 'hero-primary', onclick: choosePdf}, 'Open a PDF'),
        latest && phone
          ? el('button', {type: 'button', class: 'hero-secondary hero-more', 'aria-label': 'Choices for ' + latest.name, onclick: () => fileChoices(latest)}, icon('more', 20))
          : latest
          ? el('button', {type: 'button', class: 'hero-secondary', onclick: choosePdf}, 'Open another')
          : el('button', {type: 'button', class: 'hero-secondary', onclick: () => click('#workspace-sample')}, 'Try a sample'))),
    streakCard);

  const tools = availableActions().filter(action => !(phone && action.id === 'scan'));
  const actions = el('section', {class: 'home-section', 'aria-labelledby': 'home-actions-title'},
    el('h3', {id: 'home-actions-title', text: 'Start with a tool'}),
    el('div', {class: 'home-actions', 'data-count': String(tools.length)}, ...tools.map(action =>
      el('button', {type: 'button', class: 'home-action', 'data-action': action.id, onclick: action.run},
        icon(action.icon, 22), el('strong', {text: action.label}), el('span', {text: action.note})))));

  const listed = phone ? recent.slice(1) : recent;
  const short = phone && !allRecent && listed.length > SHORT_LIST;
  const files = listed.length ? el('section', {class: 'home-section', 'aria-labelledby': 'home-recent-title'},
    el('div', {class: 'home-section-head'},
      el('h3', {id: 'home-recent-title', text: 'Recent files'}),
      el('span', {text: 'Kept only on this device'})),
    el('div', {class: 'home-files'},
      ...(short ? listed.slice(0, SHORT_LIST) : listed).map(entry => fileRow(entry, el('div', {class: 'home-file'},
        el('button', {type: 'button', class: 'home-file-open', onclick: () => reopen(entry)},
          preview(entry),
          el('strong', {text: entry.name}),
          el('span', {text: relativeTime(entry.opened, now.getTime()) + ', ' + formatSize(entry.size)})),
        el('button', {type: 'button', class: 'home-file-forget', 'aria-label': 'Remove ' + entry.name + ' from recent files', onclick: () => forgetFile(entry)}, icon('close', 16)),
        el('button', {type: 'button', class: 'home-file-more', 'aria-label': 'Choices for ' + entry.name, onclick: () => fileChoices(entry)}, icon('more', 20)))))),
    short ? el('button', {type: 'button', class: 'home-show-all', onclick: showAllRecent}, 'Show all ' + listed.length) : null) : null;

  const tracker = trackerSection(relativeTime);
  const sections = phone
    ? (hasWaiting() ? [tracker, files, actions] : [files, actions, tracker])
    : (hasWaiting() ? [tracker, actions, files] : [actions, files, tracker]);
  const about = globalThis.PDFStudioNative ? null : el('p', {class: 'home-about'}, el('a', {href: './', text: 'About Pagebrisk PDF and its apps'}));
  home.replaceChildren(el('div', {class: 'home-inner'}, ...[hero, installCard(), ...sections, about].filter(Boolean)));
}

function showAllRecent() {
  allRecent = true;
  renderHome();
  // The button that was pressed is gone, so focus moves to the first file it revealed.
  home.querySelectorAll('.home-file-open')[SHORT_LIST]?.focus({preventScroll: true});
}
compact.addEventListener('change', () => renderHome());

new MutationObserver(() => showHome(!emptyState.hidden))
  .observe(emptyState, {attributes: true, attributeFilter: ['hidden']});

home.addEventListener('dragover', event => {
  if (![...event.dataTransfer.items].some(item => item.kind === 'file')) return;
  event.preventDefault();
  home.setAttribute('data-drop', '');
});
home.addEventListener('dragleave', event => { if (!home.contains(event.relatedTarget)) home.removeAttribute('data-drop'); });
home.addEventListener('drop', event => {
  home.removeAttribute('data-drop');
  const files = [...event.dataTransfer.files];
  const file = files.find(item => item.type === 'application/pdf' || /\.pdf$/i.test(item.name));
  const officeTypes = new RegExp('(' + OFFICE_ACCEPT.replace(/\./g, '\\.').replace(/,/g, '|') + ')$', 'i');
  const office = cloud.office && files.find(item => officeTypes.test(item.name));
  if (!file && !office) return;
  event.preventDefault();
  if (file) bridge()?.open(file);
  else void convertDroppedOffice(office);
});
onTrackerChange(() => renderHome());
cloudReady.then(() => {
  if (cloud.requests) joinToolMenu(['request']);
  if (cloud.requests || cloud.office) renderHome();
});
void drive.then(() => { if (driveOpens()) renderHome(); });

app.addEventListener('pdf-opened', ({detail}) => {
  markActive();
  openKey = detail.file?.savedPath || detail.file?.name || '';
  void rememberFile(detail.file, detail.file?.savedPath).then(() => rememberPreview(openKey));
  showHome(false);
  const action = pending;
  pending = null;
  if (action) setTimeout(action, 0);
});
// Recent files hold the version saved last, so Continue never brings back an older one.
app.addEventListener('pdf-saved', ({detail}) => {
  const before = openKey;
  const key = openKey = detail.path || detail.name;
  void rememberFile(new File([detail.data], detail.name, {type: 'application/pdf'}), detail.path).then(async () => {
    // The first save in the phone app gives the file its own place, which replaces the entry it was opened from.
    if (detail.path && before !== key) await forgetFile({name: before});
    await rememberPreview(key);
  });
});
app.addEventListener('pdf-installable', () => renderHome());
app.addEventListener('pdf-operation', ({detail}) => {
  if (detail.active === false && bridge()?.ready) markActive();
});
// The website's pages link here with the sample already open, or with one tool ready. Browsers open the file
// picker only after a press in the app itself, so a tool waits behind one button that says what comes next.
const TASKS = {
  merge: ['Merge PDFs', 'Choose PDFs', () => click('#merge')],
  images: ['Photos to PDF', 'Choose photos', () => click('#images')],
  compress: ['Compress a PDF', 'Choose a PDF', withDocument(() => openTool('compress'))],
  export: ['PDF to JPG', 'Choose a PDF', withDocument(() => openTool('export'))],
  word: ['PDF to Word', 'Choose a PDF', withDocument(() => openTool('convert'))],
  edit: ['Edit a PDF', 'Choose a PDF', withDocument(() => openTool('existing'))],
  sign: ['Sign a PDF', 'Choose a PDF', withDocument(() => openGroup('sign'))],
  split: ['Split a PDF', 'Choose a PDF', withDocument(() => openTool('organize'))],
};
const wanted = location.hash.slice(1);
const task = TASKS[/^tool=(\w+)$/.exec(wanted)?.[1]];
if (task || ['sample', 'file'].includes(wanted)) history.replaceState(null, '', location.pathname + location.search);
if (wanted === 'sample') click('#workspace-sample');
if (wanted === 'file') void openArrival();
if (task) openSheet(task[0], [['open', task[1], task[2]]]);

/** Opens the PDF that was chosen on the landing page. welcome.js left it in this browser's storage. */
async function openArrival() {
  const NAME = 'pdfstudio-arrivals';
  const arrival = await new Promise(resolve => {
    const request = indexedDB.open(NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('files');
    request.onerror = () => resolve(null);
    request.onsuccess = () => {
      const db = request.result;
      const get = db.transaction('files').objectStore('files').get('file');
      get.onsuccess = () => { db.close(); resolve(get.result); };
      get.onerror = () => { db.close(); resolve(null); };
    };
  }).catch(() => null);
  try { indexedDB.deleteDatabase(NAME); } catch { /* storage unavailable */ }
  if (arrival) await bridge().open(new File([arrival.bytes], arrival.name, {type: 'application/pdf'}));
  else openSheet('Your PDF did not arrive', [['open', 'Choose it again', choosePdf]]);
}
document.getElementById('files')?.addEventListener('cancel', () => { pending = null; });

// ---- Command bar ----------------------------------------------------------

const paletteInput = el('input', {type: 'search', 'aria-label': 'Search actions', placeholder: 'Search tools and files', autocomplete: 'off', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'palette-list'});
const paletteList = el('ul', {id: 'palette-list', role: 'listbox', 'aria-label': 'Actions'});
const palette = el('dialog', {id: 'command-palette', 'aria-label': 'Command bar'},
  el('div', {class: 'palette-field'}, icon('search', 18), paletteInput, el('button', {type: 'button', class: 'palette-close', onclick: () => palette.close()}, 'Cancel')), paletteList);
app.append(palette);
let shown = [];
let selected = 0;

function renderPalette() {
  shown = filterCommands(commands(), paletteInput.value);
  selected = Math.min(selected, Math.max(shown.length - 1, 0));
  paletteList.replaceChildren(...(shown.length ? shown.map((command, index) => el('li', {
    id: 'palette-option-' + index, role: 'option', 'aria-selected': String(index === selected),
    onclick: () => runCommand(index), onpointermove: () => { if (selected !== index) { selected = index; markSelected(); } },
  }, icon(command.icon), el('span', {class: 'palette-label', text: command.label}), command.note ? el('small', {text: command.note}) : null))
    : [el('li', {class: 'palette-empty', text: 'Nothing found. Try “sign”, “word” or “password”.'})]));
  markSelected();
}

function markSelected() {
  [...paletteList.children].forEach((row, index) => { if (row.id) row.setAttribute('aria-selected', String(index === selected)); });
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

app.addEventListener('open-command-bar', openPalette);
showHome(true);
