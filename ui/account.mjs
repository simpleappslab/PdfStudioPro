// Pagebrisk PDF: the account dialog. Signing in is optional, and no PDF is ever part of an account.
// Off unless the build knows a Supabase project (see cloud.mjs).
import {el, icon} from './icons.mjs';
import {cloudConfig, currentPerson, signInWays, startSignIn, finishSignIn, sendCode, verifyCode, signOut, deleteAccount} from './cloud.mjs';
import {EMAIL_PATTERN} from './request-core.mjs';

const ANSWER = 'pdfstudio.signin-answer';
const app = document.getElementById('pdf-app');
let waiting = null;
let settle = null;

const title = el('h2', {id: 'account-title'});
const note = el('p');
const error = el('p', {class: 'sign-error', role: 'alert'});
const content = el('div', {class: 'sign-step'});
const actions = el('div', {class: 'sign-actions'});
const dialog = el('dialog', {id: 'account-dialog', 'aria-labelledby': 'account-title'},
  el('div', {class: 'sign-head'}, title, note), content, actions);
app.append(dialog);
dialog.addEventListener('close', () => { waiting = null; settle?.(Boolean(currentPerson())); settle = null; });

const button = (label, onclick, style = '') => el('button', {type: 'button', class: style, onclick}, label);
const close = (label = 'Close') => button(label, () => dialog.close());
function show(heading, text, inside, ...buttons) {
  title.textContent = heading;
  note.textContent = text;
  error.textContent = '';
  content.replaceChildren(...inside, error);
  actions.replaceChildren(...buttons);
}

/** Runs one request with its button off, and says in the dialog what went wrong. */
async function attempt(control, busy, work) {
  const label = control.textContent;
  control.disabled = true;
  control.textContent = busy;
  error.textContent = '';
  try { await work(); } catch (problem) {
    error.textContent = problem.message;
    control.disabled = false;
    control.textContent = label;
  }
}

const signedIn = () => {
  dialog.close();
  app.dispatchEvent(new CustomEvent('account-said', {detail: 'Signed in as ' + currentPerson().email + '.'}));
};

const address = el('input', {id: 'account-email', type: 'email', autocomplete: 'email', inputmode: 'email', maxlength: '254', placeholder: 'name@example.com'});
const askCode = button('Email me a code', null);
askCode.type = 'submit';
const emailForm = el('form', {class: 'account-form', novalidate: true, onsubmit: async event => {
  event.preventDefault();
  const email = address.value.trim().toLowerCase();
  if (!EMAIL_PATTERN.test(email)) { error.textContent = 'Enter a valid email address.'; address.focus(); return; }
  await attempt(askCode, 'Sending…', async () => { await sendCode(email); showCode(email); });
}}, el('p', {class: 'account-or', text: 'or'}), el('label', {for: 'account-email'}, 'Email address'), address, askCode);

function showCode(email) {
  const code = el('input', {id: 'account-code', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '10'});
  const check = button('Sign in', null, 'primary');
  check.type = 'submit';
  check.setAttribute('form', 'account-code-form');
  const again = button('Send a new code', () => attempt(again, 'Sending…', async () => { await sendCode(email); showCode(email); note.textContent = 'We sent a new code to ' + email + '.'; }), 'sign-link');
  show('Check your email', 'We sent a code to ' + email + '. It works for one hour. Look in spam too.',
    [el('form', {id: 'account-code-form', class: 'account-form', novalidate: true, onsubmit: event => {
      event.preventDefault();
      if (code.value.replace(/\D/g, '').length < 6) { error.textContent = 'Enter the whole code from the email.'; code.focus(); return; }
      void attempt(check, 'Checking…', async () => { await verifyCode(email, code.value); signedIn(); });
    }}, el('label', {for: 'account-code'}, 'Code from the email'), code, again)],
    button('Back', () => openSignIn()), check);
  code.focus();
}

// Email appears only when the server sends codes.
function openSignIn() {
  showSignIn();
  void prepare();
  emailForm.hidden = true;
  signInWays().then(ways => { emailForm.hidden = !ways.email; }, () => {});
}

function showSignIn() {
  askCode.disabled = false;
  askCode.textContent = 'Email me a code';
  show('Sign in', 'An account is optional. Every tool works without one, and your PDFs stay on this device.',
    [el('button', {type: 'button', class: 'google-button', onclick: google}, el('img', {src: 'assets/google-g.svg', alt: '', width: '20', height: '20'}), 'Sign in with Google'), emailForm],
    close('Not now'));
}

function showPerson() {
  const {name, email} = currentPerson();
  show('Your account', 'We keep your name and email address, never your PDFs.',
    [el('div', {class: 'account-card'}, el('span', {class: 'account-letter', 'aria-hidden': 'true', text: (name || email).slice(0, 1).toUpperCase()}),
      el('div', {}, name ? el('strong', {text: name}) : null, el('span', {text: email})))],
    button('Delete account', showDelete, 'account-delete'),
    button('Sign out', async () => { await signOut(); dialog.close(); app.dispatchEvent(new CustomEvent('account-said', {detail: 'You are signed out.'})); }),
    close());
}

function showDelete() {
  const remove = button('Delete account', () => attempt(remove, 'Deleting…', async () => {
    await deleteAccount();
    dialog.close();
    app.dispatchEvent(new CustomEvent('account-said', {detail: 'Your account is deleted.'}));
  }), 'danger');
  show('Delete your account?', 'This removes your name, email address and sign-in from our server. It cannot be undone. PDFs on this device stay where they are.',
    [], button('Keep it', showPerson), remove);
  actions.firstChild.focus();
}

// The address is ready before the press, because a browser only allows a new window during the press itself.
let next = null;
const prepare = () => startSignIn(new URL('signin.html', document.baseURI).href.split(/[?#]/)[0]).then(ready => { next = ready; }, () => { next = null; });

function google() {
  error.textContent = '';
  if (!next) { error.textContent = 'This browser could not start the sign in. Reload the page, then try again.'; return; }
  const {url, secret} = next;
  waiting = secret;
  try { localStorage.removeItem(ANSWER); } catch { /* said below */ }
  // window.open, because a script on this page calls something else open.
  if (!window.open(url, 'pdfstudio-google', 'popup,width=' + Math.min(520, screen.availWidth) + ',height=680')) {
    waiting = null;
    error.textContent = 'Your browser blocked the Google window. Allow pop-ups for this site, then try again.';
  }
}

// signin-page.mjs leaves the answer here. A phone may have paused this tab meanwhile, so it also looks on return.
async function collect() {
  if (!waiting) return;
  let answer = null;
  try {
    answer = JSON.parse(localStorage.getItem(ANSWER));
    localStorage.removeItem(ANSWER);
  } catch { /* storage unavailable */ }
  if (!answer) return;
  const secret = waiting;
  waiting = null;
  if (answer.problem) {
    error.textContent = answer.problem === 'access_denied' ? 'You are not signed in. Try again when you are ready.' : 'Google sign in did not finish. Try again.';
    void prepare();
    return;
  }
  await attempt(content.querySelector('.google-button'), 'Signing in…', async () => {
    try { await finishSignIn(answer.code, secret); } catch (problem) { showSignIn(); void prepare(); throw problem; }
    signedIn();
  });
}
addEventListener('storage', event => { if (event.key === ANSWER && event.newValue) void collect(); });
addEventListener('focus', () => void collect());
document.addEventListener('visibilitychange', () => { if (!document.hidden) void collect(); });
app.addEventListener('account-said', ({detail}) => globalThis.PDFStudioBridge?.status(detail));

// Google refuses its sign-in page inside apps that wrap a website, so the phone wrapper never offers this.
export const accounts = cloudConfig().then(config => Boolean(config) && !globalThis.PDFStudioNative);

export function openAccount() {
  if (currentPerson()) showPerson(); else openSignIn();
  dialog.showModal();
}

/** Resolves true once someone is signed in, or false if they close the dialog. */
export function ensureSignedIn() {
  if (currentPerson()) return Promise.resolve(true);
  openAccount();
  return new Promise(resolve => { settle = resolve; });
}

// On Home the button sits beside the theme. With a PDF open, the same dialog is in the menu.
const letter = el('span', {class: 'account-letter', 'aria-hidden': 'true'});
const opener = el('button', {type: 'button', id: 'shell-account', hidden: true, onclick: openAccount});
document.getElementById('theme').before(opener);
function label() {
  const person = currentPerson();
  letter.textContent = person ? (person.name || person.email).slice(0, 1).toUpperCase() : '';
  opener.replaceChildren(person ? letter : icon('person'));
  opener.setAttribute('aria-label', person ? 'Account: ' + person.email : 'Sign in');
  opener.title = opener.getAttribute('aria-label');
}
addEventListener('pdfstudio-account', label);
addEventListener('storage', event => { if (event.key === 'pdfstudio.session') label(); });
label();
void accounts.then(on => { opener.hidden = !on; });
