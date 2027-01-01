// Pagebrisk PDF: themes and the App settings dialog behind the profile button. It never needs a sign-in.
import {THEMES, SYSTEM_THEME, resolveTheme, isDarkTheme} from './home-core.mjs';
import {el, icon} from './icons.mjs';
import {accounts, openAccount} from './account.mjs';
import {currentPerson} from './cloud.mjs';
import {readStore, writeStore} from './dom.mjs';

const THEME_KEY = 'pdfstudio.theme';
const ENGINE_THEME_KEY = 'allnote-pdf-theme';
const app = document.getElementById('pdf-app');

// ---- Themes ---------------------------------------------------------------

const prefersDark = matchMedia('(prefers-color-scheme: dark)');
let themePreference = readStore(THEME_KEY) ?? SYSTEM_THEME;
export const themeChoices = [{id: SYSTEM_THEME, name: 'Match my device', note: 'Light or dark, as your device is set'}, ...THEMES];

function applyTheme() {
  const id = resolveTheme(themePreference, prefersDark.matches);
  const dark = isDarkTheme(id);
  document.body.dataset.theme = id;
  document.body.toggleAttribute('data-dark', dark);
  // The browser's own bars follow the top bar.
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(document.body).getPropertyValue('--bg').trim() || '#4f46d6');
  try { localStorage.setItem(ENGINE_THEME_KEY, dark ? 'dark' : 'light'); } catch { /* private mode */ }
}

export function setTheme(preference) {
  themePreference = preference;
  writeStore(THEME_KEY, preference);
  applyTheme();
}
prefersDark.addEventListener('change', applyTheme);
applyTheme();
// The engine still looks for its own light/dark button, so it stays in the page, out of sight.
const engineTheme = document.getElementById('theme');
engineTheme.hidden = true;

// ---- App settings -----------------------------------------------------------

/** Home owns the recent files. It fills these in, so this module never touches the stored PDFs. */
export const recentFiles = {count: () => 0, clear: async () => {}};

const close = () => dialog.close();
const section = (id, title, ...children) => el('section', {'aria-labelledby': 'settings-' + id}, el('h3', {id: 'settings-' + id, text: title}), ...children);
const row = (glyph, title, note, run) => el('button', {type: 'button', class: 'settings-row', onclick: run},
  glyph, el('span', {}, el('strong', {text: title}), note ? el('small', {text: note}) : null), icon('next', 16));
const initial = person => el('span', {class: 'account-letter', 'aria-hidden': 'true', text: (person.name || person.email).slice(0, 1).toUpperCase()});

const themes = el('div', {class: 'settings-themes', role: 'radiogroup', 'aria-labelledby': 'settings-theme'},
  ...themeChoices.map(theme => el('label', {},
    el('input', {type: 'radio', name: 'settings-theme', value: theme.id, onchange: () => setTheme(theme.id)}),
    el('span', {class: 'theme-chip', 'data-chip': theme.id}), el('span', {text: theme.id === SYSTEM_THEME ? 'My device' : theme.name}))));
const accountPlace = el('div', {class: 'settings-account'});
const filesPlace = el('div', {role: 'group', 'aria-labelledby': 'settings-files'});
const morePlace = el('div', {class: 'settings-more'});
const closeButton = el('button', {type: 'button', class: 'settings-close', 'aria-label': 'Close', onclick: close}, icon('close'));
const dialog = el('dialog', {id: 'settings-dialog', 'aria-labelledby': 'settings-title'},
  el('div', {class: 'settings-head'}, el('h2', {id: 'settings-title', text: 'App settings'}), closeButton),
  el('div', {class: 'settings-body'}, accountPlace, section('theme', 'Theme', themes), section('files', 'Recent files', filesPlace), morePlace));
app.append(dialog);
dialog.addEventListener('click', event => { if (event.target === dialog) close(); });

let accountsOn = false;
function drawAccount() {
  const person = currentPerson();
  const open = () => { close(); openAccount(); };
  accountPlace.hidden = !accountsOn;
  accountPlace.replaceChildren(person ? row(initial(person), person.name || person.email, person.name ? person.email : 'Signed in', open)
    : row(icon('person'), 'Sign in', 'Optional. Every tool works without an account', open));
}

function drawFiles(cleared = false) {
  const count = recentFiles.count();
  const text = count ? count + (count === 1 ? ' file' : ' files') + (globalThis.PDFStudioBridge?.ready ? ' besides the open PDF' : ' on Home') + ', kept only on this device' : cleared ? 'Recent files cleared' : 'Nothing to clear';
  const clear = el('button', {type: 'button', disabled: !count, onclick: askToClear}, 'Clear');
  filesPlace.replaceChildren(el('div', {class: 'settings-line'}, el('p', {role: 'status', text}), clear));
}
function askToClear() {
  const keep = el('button', {type: 'button', onclick: () => { drawFiles(); filesPlace.querySelector('button').focus(); }}, 'Keep');
  const clear = el('button', {type: 'button', class: 'danger', onclick: async () => {
    clear.disabled = true;
    await recentFiles.clear();
    drawFiles(true);
    closeButton.focus();
  }}, 'Clear files');
  filesPlace.replaceChildren(el('div', {class: 'settings-line', 'data-asking': true},
    el('p', {text: 'This also deletes the copies kept here, including any PDF you have not saved elsewhere.'}), keep, clear));
  keep.focus();
}

function drawMore() {
  morePlace.replaceChildren(...[
    globalThis.PDFStudioInstall?.canInstall() && row(icon('save'), 'Install app', 'Opens in its own window and works offline', () => { close(); void globalThis.PDFStudioInstall.install(); }),
    matchMedia('(min-width: 901px)').matches && row(icon('keyboard'), 'Keyboard shortcuts', '', () => { close(); globalThis.PDFStudioShortcuts?.(); }),
  ].filter(Boolean));
  morePlace.hidden = !morePlace.childElementCount;
}

export function openSettings() {
  for (const input of themes.querySelectorAll('input')) input.checked = input.value === themePreference;
  drawAccount();
  drawFiles();
  drawMore();
  if (!dialog.open) dialog.showModal();
  dialog.querySelector('.settings-body').scrollTop = 0;
}

// ---- The profile button -----------------------------------------------------

const opener = el('button', {type: 'button', id: 'shell-account', 'aria-haspopup': 'dialog', onclick: openSettings});
engineTheme.before(opener);
function label() {
  const person = accountsOn ? currentPerson() : null;
  opener.replaceChildren(person ? initial(person) : icon('person'));
  opener.setAttribute('aria-label', person ? 'App settings, signed in as ' + person.email : 'App settings');
  opener.title = opener.getAttribute('aria-label');
  if (dialog.open) drawAccount();
}
addEventListener('pdfstudio-account', label);
addEventListener('storage', event => { if (event.key === 'pdfstudio.session') label(); });
label();
void accounts.then(on => { accountsOn = on; label(); });
