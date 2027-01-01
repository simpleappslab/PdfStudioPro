// PDF Studio Pro: ask other people to sign, track who has signed, and convert Office files to PDF.
// These need the free cloud backend (backend/README.md); without cloud.json they stay hidden.
import {cloudConfig, signedInEmail, sendCode, verifyCode, signOut, callFunction} from './cloud.mjs';
import {
  SIGNER_COLORS, FIELD_TYPES, fieldType, defaultFields, clampField, removeSignerFields, swapSignerFields,
  missingSignatures, signerProblem, envelopeSummary, EMAIL_PATTERN,
} from './request-core.mjs';

const app = document.getElementById('pdf-app');
const bridge = () => globalThis.PDFStudioBridge;
const SENDER_KEY = 'pdfstudio.sender-name';
export const OFFICE_ACCEPT = '.doc,.docx,.odt,.rtf,.txt,.xls,.xlsx,.ods,.csv,.ppt,.pptx,.odp,.pages,.numbers,.key';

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

/** What the build switched on. Each sends a PDF to a server, so accounts alone never turn them on. */
export const cloud = {requests: false, office: false};
export const cloudReady = cloudConfig().then(config => {
  cloud.requests = Boolean(config?.requests);
  cloud.office = Boolean(config?.office);
});

// ---- Sign in with an emailed code ---------------------------------------

const accountEmail = el('input', {id: 'account-email', type: 'email', autocomplete: 'email', inputmode: 'email', maxlength: '254', required: true});
const accountCode = el('input', {id: 'account-code', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '10', pattern: '[0-9 ]*'});
const accountError = el('p', {class: 'sign-error', role: 'alert'});
const accountNote = el('p', {class: 'sign-note'});
const codeRow = el('div', {class: 'account-code', hidden: true}, el('label', {for: 'account-code'}, '6-digit code'), accountCode);
const accountButton = el('button', {type: 'submit', class: 'primary'}, 'Email me a code');
const accountForm = el('form', {class: 'sign-step', method: 'dialog'},
  el('label', {for: 'account-email'}, 'Your email'), accountEmail, codeRow, accountNote, accountError);
const accountDialog = el('dialog', {id: 'account-dialog', 'aria-labelledby': 'account-title'},
  el('div', {class: 'sign-head'},
    el('h2', {id: 'account-title', text: 'Sign in to continue'}),
    el('p', {text: 'Sending documents for signature and converting Office files use our secure cloud. We email you a code: no password needed.'})),
  accountForm,
  el('div', {class: 'sign-actions'},
    el('button', {type: 'button', onclick: () => accountDialog.close('cancel')}, 'Cancel'),
    accountButton));
accountButton.setAttribute('form', 'account-form');
accountForm.id = 'account-form';
app.append(accountDialog);

let accountResolve = null;
accountForm.addEventListener('submit', async event => {
  event.preventDefault();
  accountError.textContent = '';
  const email = accountEmail.value.trim().toLowerCase();
  if (!EMAIL_PATTERN.test(email)) { accountError.textContent = 'Enter a valid email address.'; return; }
  accountButton.disabled = true;
  try {
    if (codeRow.hidden) {
      accountButton.textContent = 'Sending…';
      await sendCode(email);
      codeRow.hidden = false;
      accountEmail.readOnly = true;
      accountNote.textContent = 'We sent a code to ' + email + '. It can take a minute to arrive; check spam too.';
      accountButton.textContent = 'Sign in';
      accountCode.focus();
    } else {
      accountButton.textContent = 'Checking…';
      await verifyCode(email, accountCode.value);
      accountDialog.close('ok');
    }
  } catch (error) {
    accountError.textContent = error.message;
    accountButton.textContent = codeRow.hidden ? 'Email me a code' : 'Sign in';
  } finally {
    accountButton.disabled = false;
  }
});
accountDialog.addEventListener('close', () => {
  accountResolve?.(accountDialog.returnValue === 'ok');
  accountResolve = null;
});

/** Resolves true once someone is signed in, or false if they close the dialog. */
export function ensureSignedIn() {
  if (signedInEmail()) return Promise.resolve(true);
  accountError.textContent = '';
  accountNote.textContent = '';
  accountCode.value = '';
  codeRow.hidden = true;
  accountEmail.readOnly = false;
  accountButton.textContent = 'Email me a code';
  accountDialog.returnValue = '';
  accountDialog.showModal();
  accountEmail.focus();
  return new Promise(resolve => { accountResolve = resolve; });
}

// ---- Request signatures --------------------------------------------------

const state = {step: 0, signers: [], fields: [], ordered: true, active: 0, tool: 'signature', pages: [], scale: 1, pdf: null};

const stepLabels = ['People', 'Fields', 'Send'];
const stepper = el('ol', {class: 'request-steps', 'aria-label': 'Steps'});
const requestError = el('p', {class: 'sign-error', role: 'alert'});
const backButton = el('button', {type: 'button', onclick: () => go(state.step - 1)}, 'Back');
const nextButton = el('button', {type: 'button', class: 'primary', onclick: () => next()}, 'Next');
const peopleList = el('ol', {class: 'request-people'});
const orderToggle = el('input', {type: 'checkbox', id: 'request-ordered', checked: true, onchange: () => { state.ordered = orderToggle.checked; renderPeople(); }});
const peopleStep = el('section', {class: 'request-panel', 'aria-labelledby': 'request-people-title'},
  el('h3', {id: 'request-people-title', text: 'Who needs to sign?'}),
  peopleList,
  el('div', {class: 'request-row'},
    el('button', {type: 'button', class: 'request-add', onclick: () => addSigner()}, '+ Add signer'),
    el('button', {type: 'button', class: 'sign-link', onclick: () => addSigner(true)}, 'Add me')),
  el('label', {class: 'request-check', for: 'request-ordered'}, orderToggle, el('span', {text: 'Sign in this order (each person gets the email after the one before signs)'})));

const signerPicker = el('div', {class: 'request-signer-picker', role: 'radiogroup', 'aria-label': 'Fields for'});
const toolPicker = el('div', {class: 'request-tools', role: 'radiogroup', 'aria-label': 'Field type'});
const pagesView = el('div', {class: 'request-pages', 'aria-label': 'Document pages'});
const fieldsStep = el('section', {class: 'request-panel request-fields', hidden: true, 'aria-labelledby': 'request-fields-title'},
  el('div', {class: 'request-fields-bar'},
    el('h3', {id: 'request-fields-title', text: 'Place fields'}),
    el('p', {class: 'sign-note', text: 'We added a signature and date for each person on the last page. Tap a page to add more; drag to move.'}),
    signerPicker, toolPicker),
  pagesView);

const titleInput = el('input', {id: 'request-title', maxlength: '200'});
const messageInput = el('textarea', {id: 'request-message', rows: '3', maxlength: '2000', placeholder: 'Optional note, e.g. “Please sign by Friday.”'});
const senderInput = el('input', {id: 'request-sender', maxlength: '120', autocomplete: 'name'});
const sendSummary = el('ol', {class: 'request-summary'});
const sendStep = el('section', {class: 'request-panel', hidden: true, 'aria-labelledby': 'request-send-title'},
  el('h3', {id: 'request-send-title', text: 'Review and send'}),
  el('label', {for: 'request-title'}, 'Email subject: document name'), titleInput,
  el('label', {for: 'request-message'}, 'Message'), messageInput,
  el('label', {for: 'request-sender'}, 'Your name, as signers will see it'), senderInput,
  el('h4', {text: 'What happens next'}), sendSummary,
  el('p', {class: 'sign-note', text: 'Signers get a secure link by email and do not need an account. When everyone has signed, all of you get the signed PDF with a certificate of completion.'}));

const doneStep = el('section', {class: 'request-panel request-done', hidden: true, 'aria-live': 'polite'});
const requestDialog = el('dialog', {id: 'request-dialog', 'aria-labelledby': 'request-title-heading'},
  el('div', {class: 'request-head'},
    el('h2', {id: 'request-title-heading', text: 'Request signatures'}),
    stepper,
    el('button', {type: 'button', class: 'request-close', 'aria-label': 'Close', onclick: () => requestDialog.close()}, '×')),
  el('div', {class: 'request-body'}, peopleStep, fieldsStep, sendStep, doneStep),
  el('div', {class: 'sign-actions'}, requestError, backButton, nextButton));
app.append(requestDialog);

function renderSteps() {
  stepper.replaceChildren(...stepLabels.map((label, index) => el('li', {
    'aria-current': index === state.step ? 'step' : null, 'data-done': index < state.step ? '' : null,
  }, el('span', {text: String(index + 1)}), label)));
}

function signerColor(index) {
  return SIGNER_COLORS[index % SIGNER_COLORS.length];
}

function dot(index) {
  const node = el('span', {class: 'request-dot', 'aria-hidden': 'true'});
  node.style.background = signerColor(index);
  return node;
}

function addSigner(me = false) {
  const email = me ? signedInEmail() || '' : '';
  if (me && state.signers.some(signer => signer.email.toLowerCase() === email)) return;
  state.signers.push({name: me ? senderInput.value || localStorage.getItem(SENDER_KEY) || '' : '', email});
  renderPeople();
  const inputs = peopleList.lastElementChild?.querySelectorAll('input');
  (inputs?.[0]?.value ? inputs[1] : inputs?.[0])?.focus();
}

function renderPeople() {
  peopleList.replaceChildren(...state.signers.map((signer, index) => {
    const name = el('input', {'aria-label': 'Name of signer ' + (index + 1), placeholder: 'Full name', value: signer.name, maxlength: '120', autocomplete: 'off',
      oninput: event => { signer.name = event.target.value; }});
    const email = el('input', {'aria-label': 'Email of signer ' + (index + 1), placeholder: 'name@example.com', type: 'email', value: signer.email, maxlength: '254', autocomplete: 'off',
      oninput: event => { signer.email = event.target.value; }});
    return el('li', {class: 'request-person'},
      state.ordered ? el('span', {class: 'request-order', text: String(index + 1)}) : dot(index),
      el('div', {class: 'request-person-inputs'}, name, email),
      el('div', {class: 'request-person-tools'},
        el('button', {type: 'button', 'aria-label': 'Move ' + (signer.name || 'signer') + ' up', disabled: index === 0, onclick: () => move(index, -1)}, '↑'),
        el('button', {type: 'button', 'aria-label': 'Move ' + (signer.name || 'signer') + ' down', disabled: index === state.signers.length - 1, onclick: () => move(index, 1)}, '↓'),
        el('button', {type: 'button', 'aria-label': 'Remove ' + (signer.name || 'signer'), disabled: state.signers.length === 1, onclick: () => remove(index)}, '×')));
  }));
}

function move(index, by) {
  const other = index + by;
  [state.signers[index], state.signers[other]] = [state.signers[other], state.signers[index]];
  state.fields = swapSignerFields(state.fields, index, other);
  renderPeople();
}

function remove(index) {
  state.signers.splice(index, 1);
  state.fields = removeSignerFields(state.fields, index);
  if (state.active >= state.signers.length) state.active = 0;
  renderPeople();
}

// Pages and fields ----------------------------------------------------------

let pdfjs;
async function loadPages() {
  if (state.pdf) return;
  pdfjs ??= await import('./vendor/pdfjs/pdf.mjs');
  const document = await pdfjs.getDocument({data: bridge().data.slice(), isEvalSupported: false, enableXfa: false}).promise;
  state.pdf = document;
  state.pages = [];
  for (let number = 1; number <= document.numPages; number++) {
    const page = await document.getPage(number);
    const [x0, y0, x1, y1] = page.view;
    state.pages.push({page, box: {x: x0, y: y0, width: x1 - x0, height: y1 - y0}, rendered: false});
  }
}

let observer;
function renderPagesView() {
  observer?.disconnect();
  observer = new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) void paint(Number(entry.target.dataset.page));
  }, {root: pagesView, rootMargin: '400px'});
  const width = Math.min(760, pagesView.clientWidth - 24 || 700);
  pagesView.replaceChildren(...state.pages.map((info, index) => {
    const viewport = info.page.getViewport({scale: width / info.page.getViewport({scale: 1}).width});
    info.viewport = viewport;
    info.rendered = false;
    const sheet = el('div', {class: 'request-page', 'data-page': String(index), 'aria-label': 'Page ' + (index + 1)});
    sheet.style.width = viewport.width + 'px';
    sheet.style.height = viewport.height + 'px';
    sheet.append(el('canvas', {'aria-hidden': 'true'}), el('span', {class: 'request-page-number', text: 'Page ' + (index + 1) + ' of ' + state.pages.length}));
    sheet.addEventListener('click', event => {
      if (event.target !== sheet && !event.target.matches('canvas')) return;
      placeAt(index, event);
    });
    observer.observe(sheet);
    return sheet;
  }));
  drawFields();
  pagesView.querySelector('.request-page:last-child')?.scrollIntoView({block: 'end'});
}

async function paint(index) {
  const info = state.pages[index];
  if (!info || info.rendered) return;
  info.rendered = true;
  const canvas = pagesView.querySelector(`.request-page[data-page="${index}"] canvas`);
  const ratio = Math.min(2, devicePixelRatio || 1);
  canvas.width = Math.floor(info.viewport.width * ratio);
  canvas.height = Math.floor(info.viewport.height * ratio);
  canvas.style.width = info.viewport.width + 'px';
  canvas.style.height = info.viewport.height + 'px';
  await info.page.render({canvasContext: canvas.getContext('2d'), viewport: info.viewport, transform: ratio === 1 ? null : [ratio, 0, 0, ratio, 0, 0]}).promise;
}

function toViewport(index, field) {
  const {viewport} = state.pages[index];
  const [a, b] = viewport.convertToViewportPoint(field.x, field.y);
  const [c, d] = viewport.convertToViewportPoint(field.x + field.width, field.y + field.height);
  return {left: Math.min(a, c), top: Math.min(b, d), width: Math.abs(c - a), height: Math.abs(d - b)};
}

function toPdfPoint(index, left, top) {
  const [x, y] = state.pages[index].viewport.convertToPdfPoint(left, top);
  return {x, y};
}

function placeAt(index, event) {
  const sheet = event.currentTarget;
  const rect = sheet.getBoundingClientRect();
  const type = fieldType(state.tool);
  const point = toPdfPoint(index, event.clientX - rect.left, event.clientY - rect.top);
  const field = clampField({signer: state.active, kind: type.kind, page: index, x: point.x - type.width / 2, y: point.y - type.height / 2, width: type.width, height: type.height}, state.pages[index].box);
  state.fields.push(field);
  drawFields();
  pagesView.querySelector('.request-field:last-of-type')?.focus();
}

function drawFields() {
  pagesView.querySelectorAll('.request-field').forEach(node => node.remove());
  state.fields.forEach((field, fieldIndex) => {
    const sheet = pagesView.querySelector(`.request-page[data-page="${field.page}"]`);
    if (!sheet) return;
    const box = toViewport(field.page, field);
    const signer = state.signers[field.signer];
    const node = el('div', {class: 'request-field', tabindex: '0', role: 'group', 'data-kind': field.kind,
      'aria-label': fieldType(field.kind).label + ' for ' + (signer?.name || 'signer ' + (field.signer + 1)) + '. Arrow keys move it, Delete removes it.'},
      el('span', {class: 'request-field-label', text: fieldType(field.kind).label + (state.signers.length > 1 ? ' · ' + (signer?.name.split(' ')[0] || field.signer + 1) : '')}),
      el('button', {type: 'button', class: 'request-field-remove', 'aria-label': 'Remove field', onclick: event => { event.stopPropagation(); state.fields.splice(fieldIndex, 1); drawFields(); }}, '×'),
      el('span', {class: 'request-field-resize', 'aria-hidden': 'true'}));
    node.style.left = box.left + 'px';
    node.style.top = box.top + 'px';
    node.style.width = box.width + 'px';
    node.style.height = box.height + 'px';
    node.style.setProperty('--signer', signerColor(field.signer));
    enableDrag(node, fieldIndex);
    sheet.append(node);
  });
}

function enableDrag(node, fieldIndex) {
  node.addEventListener('pointerdown', event => {
    if (event.target.closest('.request-field-remove')) return;
    event.preventDefault();
    node.focus();
    node.setPointerCapture(event.pointerId);
    const resizing = event.target.classList.contains('request-field-resize');
    const start = {x: event.clientX, y: event.clientY, left: node.offsetLeft, top: node.offsetTop, width: node.offsetWidth, height: node.offsetHeight};
    const moveTo = moveEvent => {
      const dx = moveEvent.clientX - start.x;
      const dy = moveEvent.clientY - start.y;
      if (resizing) {
        node.style.width = Math.max(14, start.width + dx) + 'px';
        node.style.height = Math.max(12, start.height + dy) + 'px';
      } else {
        node.style.left = start.left + dx + 'px';
        node.style.top = start.top + dy + 'px';
      }
    };
    const finish = () => {
      node.removeEventListener('pointermove', moveTo);
      commit(node, fieldIndex);
    };
    node.addEventListener('pointermove', moveTo);
    node.addEventListener('pointerup', finish, {once: true});
    node.addEventListener('pointercancel', finish, {once: true});
  });
  node.addEventListener('keydown', event => {
    const field = state.fields[fieldIndex];
    const step = event.shiftKey ? 10 : 2;
    const moves = {ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step]};
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      state.fields.splice(fieldIndex, 1);
      drawFields();
    } else if (moves[event.key]) {
      event.preventDefault();
      const [dx, dy] = moves[event.key];
      state.fields[fieldIndex] = clampField({...field, x: field.x + dx, y: field.y + dy}, state.pages[field.page].box);
      drawFields();
      pagesView.querySelectorAll('.request-field')[fieldIndex]?.focus();
    }
  });
}

function commit(node, fieldIndex) {
  const field = state.fields[fieldIndex];
  const left = node.offsetLeft, top = node.offsetTop, width = node.offsetWidth, height = node.offsetHeight;
  const a = toPdfPoint(field.page, left, top + height);
  const b = toPdfPoint(field.page, left + width, top);
  state.fields[fieldIndex] = clampField({...field, x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y)}, state.pages[field.page].box);
  drawFields();
}

function renderPickers() {
  signerPicker.replaceChildren(...state.signers.map((signer, index) => el('button', {
    type: 'button', role: 'radio', 'aria-checked': String(index === state.active), onclick: () => { state.active = index; renderPickers(); },
  }, dot(index), signer.name || 'Signer ' + (index + 1))));
  toolPicker.replaceChildren(...FIELD_TYPES.map(type => el('button', {
    type: 'button', role: 'radio', 'aria-checked': String(type.kind === state.tool), onclick: () => { state.tool = type.kind; renderPickers(); },
  }, type.label)));
}

function renderSummary() {
  const names = state.signers.map(signer => signer.name.trim());
  sendSummary.replaceChildren(...(state.ordered
    ? names.map((name, index) => el('li', {text: index === 0 ? name + ' gets the email now.' : name + ' gets it after ' + names[index - 1] + ' signs.'}))
    : [el('li', {text: names.join(', ') + ' get the email now, and can sign in any order.'})]),
  el('li', {text: 'You get an email as each person signs, and can remind them from Home.'}));
}

// Steps ------------------------------------------------------------------------

async function go(step) {
  requestError.textContent = '';
  state.step = Math.max(0, Math.min(2, step));
  peopleStep.hidden = state.step !== 0;
  fieldsStep.hidden = state.step !== 1;
  sendStep.hidden = state.step !== 2;
  doneStep.hidden = true;
  backButton.hidden = state.step === 0;
  nextButton.hidden = false;
  nextButton.textContent = state.step === 2 ? 'Send for signature' : 'Next';
  requestDialog.toggleAttribute('data-wide', state.step === 1);
  renderSteps();
  if (state.step === 1) {
    renderPickers();
    nextButton.disabled = true;
    try {
      await loadPages();
      if (!state.fields.length) state.fields = defaultFields(state.signers.length, state.pages.length - 1, state.pages.at(-1).box);
      renderPagesView();
    } catch (error) {
      console.error(error);
      requestError.textContent = 'This PDF could not be shown. Save it and try again.';
    } finally {
      nextButton.disabled = false;
    }
  }
  if (state.step === 2) renderSummary();
}

async function next() {
  requestError.textContent = '';
  if (state.step === 3) {
    requestDialog.close();
  } else if (state.step === 0) {
    const problem = signerProblem(state.signers);
    if (problem) { requestError.textContent = problem; return; }
    void go(1);
  } else if (state.step === 1) {
    const missing = missingSignatures(state.signers, state.fields);
    if (missing.length) { requestError.textContent = 'Add a signature field for ' + missing.map(signer => signer.name).join(' and ') + '.'; return; }
    void go(2);
  } else {
    await send();
  }
}

async function send() {
  const senderName = senderInput.value.trim();
  if (senderName) localStorage.setItem(SENDER_KEY, senderName);
  nextButton.disabled = true;
  backButton.disabled = true;
  nextButton.textContent = 'Sending…';
  try {
    const form = new FormData();
    const name = (bridge().name || 'Document').replace(/\.pdf$/i, '');
    form.append('pdf', new Blob([await bridge().cleanData()], {type: 'application/pdf'}), name + '.pdf');
    form.append('meta', JSON.stringify({
      title: titleInput.value.trim() || name, message: messageInput.value.trim(), senderName, ordered: state.ordered,
      signers: state.signers.map(signer => ({name: signer.name.trim(), email: signer.email.trim()})),
      fields: state.fields.map(({signer, kind, page, x, y, width, height}) => ({signer, kind, page, x, y, width, height})),
    }));
    await callFunction('envelope', form);
    showDone();
    refreshTracker(true);
  } catch (error) {
    if (error.status === 401) {
      if (await ensureSignedIn()) return send();
    }
    requestError.textContent = error.message;
    nextButton.textContent = 'Send for signature';
  } finally {
    nextButton.disabled = false;
    backButton.disabled = false;
  }
}

function showDone() {
  peopleStep.hidden = fieldsStep.hidden = sendStep.hidden = true;
  backButton.hidden = true;
  nextButton.textContent = 'Done';
  doneStep.hidden = false;
  const first = state.ordered ? state.signers[0].name : state.signers.map(signer => signer.name).join(', ');
  doneStep.replaceChildren(
    el('div', {class: 'request-done-mark', 'aria-hidden': 'true', text: '✓'}),
    el('h3', {text: 'Sent'}),
    el('p', {text: 'We emailed ' + first + '. You will get an email as people sign, and the signed PDF when everyone is done.'}),
    el('p', {class: 'sign-note', text: 'Track it any time under “Waiting on others” on Home.'}));
  state.step = 3;
  stepper.querySelectorAll('li').forEach(item => { item.removeAttribute('aria-current'); item.setAttribute('data-done', ''); });
}

export async function openRequest() {
  const studio = bridge();
  if (!studio?.ready) return;
  if (studio.encrypted) { studio.status('Remove the PDF’s password before sending it for signature.'); return; }
  if (!await ensureSignedIn()) return;
  state.step = 0;
  state.signers = [{name: '', email: ''}];
  state.fields = [];
  state.ordered = true;
  state.active = 0;
  state.tool = 'signature';
  void state.pdf?.loadingTask.destroy();
  state.pdf = null;
  orderToggle.checked = true;
  titleInput.value = (studio.name || 'Document').replace(/\.pdf$/i, '');
  messageInput.value = '';
  senderInput.value = localStorage.getItem(SENDER_KEY) || '';
  renderPeople();
  requestDialog.showModal();
  void go(0);
  peopleList.querySelector('input')?.focus();
}

requestDialog.addEventListener('close', () => {
  observer?.disconnect();
  void state.pdf?.loadingTask.destroy();
  state.pdf = null;
  pagesView.replaceChildren();
});

// ---- Waiting on others (Home) --------------------------------------------

let envelopes = null;
let loadedAt = 0;
let loading = null;
const listeners = new Set();

export function onTrackerChange(listener) {
  listeners.add(listener);
}

export function refreshTracker(force = false) {
  if (!cloud.requests || !signedInEmail()) { envelopes = null; return; }
  if (!force && (loading || Date.now() - loadedAt < 30_000)) return;
  loading = callFunction('envelope', {action: 'list'})
    .then(data => { envelopes = data.envelopes; loadedAt = Date.now(); })
    .catch(() => { /* keep the last list */ })
    .finally(() => { loading = null; listeners.forEach(listener => listener()); });
}

async function envelopeAction(action, envelope, button) {
  const label = button.textContent;
  button.disabled = true;
  button.textContent = {remind: 'Sending…', cancel: 'Cancelling…', download: 'Preparing…'}[action];
  try {
    const result = await callFunction('envelope', {action, id: envelope.id});
    if (action === 'download') {
      const response = await fetch(result.url);
      if (!response.ok) throw Error('The download failed. Try again.');
      const blob = await response.blob();
      const file = new File([blob], result.name, {type: 'application/pdf'});
      bridge()?.open(file);
    } else {
      bridge()?.status(action === 'remind' ? 'Reminder sent to ' + result.reminded.join(', ') + '.' : 'Request cancelled.');
      refreshTracker(true);
    }
  } catch (error) {
    bridge()?.status(error.message);
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
}

/** True when a request is still out for signature, so Home can show the tracker first. */
export function hasWaiting() {
  return Boolean(envelopes?.some(envelope => envelope.status === 'sent'));
}

/** The “Waiting on others” section for Home, or null when cloud features are off. */
export function trackerSection(relativeTime) {
  if (!cloud.requests) return null;
  const email = signedInEmail();
  const head = el('div', {class: 'home-section-head'},
    el('h3', {id: 'home-requests-title', text: 'Waiting on others'}),
    email
      ? el('span', {}, email + ' · ', el('button', {type: 'button', class: 'sign-link', onclick: () => { signOut(); listeners.forEach(listener => listener()); }}, 'Sign out'))
      : null);
  const section = el('section', {class: 'home-section', 'aria-labelledby': 'home-requests-title'}, head);
  if (!email) {
    section.append(el('p', {class: 'home-empty', text: 'Send a PDF to others to sign. You will see who has signed here.'}));
    return section;
  }
  refreshTracker();
  if (!envelopes) {
    section.append(el('p', {class: 'home-empty', text: loading ? 'Loading your requests…' : 'Your requests will show here.'}));
    return section;
  }
  if (!envelopes.length) {
    section.append(el('p', {class: 'home-empty', text: 'Nothing waiting. Open a PDF and choose “Request signatures”.'}));
    return section;
  }
  const now = Date.now();
  section.append(el('ul', {class: 'home-requests'}, ...envelopes.slice(0, 8).map(envelope => {
    const summary = envelopeSummary(envelope);
    const actions = [];
    if (envelope.status === 'sent') {
      actions.push(el('button', {type: 'button', onclick: event => envelopeAction('remind', envelope, event.currentTarget)}, 'Remind'));
      actions.push(el('button', {type: 'button', class: 'sign-link', onclick: event => { if (confirm('Cancel “' + envelope.title + '”? Signers will no longer be able to sign it.')) void envelopeAction('cancel', envelope, event.currentTarget); }}, 'Cancel'));
    }
    if (envelope.status === 'completed') actions.push(el('button', {type: 'button', class: 'primary', onclick: event => envelopeAction('download', envelope, event.currentTarget)}, 'Open signed PDF'));
    return el('li', {class: 'home-request', 'data-tone': summary.tone},
      el('div', {class: 'home-request-text'},
        el('strong', {text: envelope.title}),
        el('span', {text: summary.detail + ' · sent ' + relativeTime(Date.parse(envelope.created_at), now)})),
      el('span', {class: 'home-request-badge', text: summary.label}),
      el('div', {class: 'home-request-actions'}, ...actions));
  })));
  return section;
}

// ---- Office to PDF --------------------------------------------------------

const officeInput = el('input', {type: 'file', accept: OFFICE_ACCEPT, hidden: true});
const officeStatus = el('p', {'aria-live': 'polite'});
const officeError = el('p', {class: 'sign-error', role: 'alert'});
const officeDialog = el('dialog', {id: 'office-dialog', 'aria-labelledby': 'office-title'},
  el('div', {class: 'sign-head'},
    el('h2', {id: 'office-title', text: 'Office file to PDF'}),
    el('p', {text: 'Word, Excel, PowerPoint and OpenDocument files, up to 20 MB. The file is converted on our server and not kept.'})),
  el('div', {class: 'sign-step'}, el('div', {class: 'office-progress', 'aria-hidden': 'true'}, el('span')), officeStatus, officeError),
  el('div', {class: 'sign-actions'},
    el('button', {type: 'button', onclick: () => officeDialog.close()}, 'Close'),
    el('button', {type: 'button', class: 'primary', onclick: () => officeInput.click()}, 'Choose another file')));
app.append(officeDialog, officeInput);

officeInput.addEventListener('change', () => {
  const file = officeInput.files[0];
  officeInput.value = '';
  if (file) void convertOffice(file);
});

async function convertOffice(file) {
  officeError.textContent = '';
  officeStatus.textContent = 'Converting ' + file.name + '… The first file after a quiet spell can take 10 to 20 seconds while the server wakes up.';
  officeDialog.setAttribute('data-busy', '');
  if (!officeDialog.open) officeDialog.showModal();
  try {
    if (file.size > 20 * 1024 * 1024) throw Error('That file is over 20 MB.');
    const form = new FormData();
    form.append('file', file, file.name);
    const response = await callFunction('convert', form, {raw: true});
    const name = decodeURIComponent(response.headers.get('X-File-Name') || 'Converted.pdf');
    const pdf = new File([await response.blob()], name, {type: 'application/pdf'});
    officeDialog.close();
    bridge()?.open(pdf);
  } catch (error) {
    if (error.status === 401 && await ensureSignedIn()) return convertOffice(file);
    officeStatus.textContent = '';
    officeError.textContent = error.message;
  } finally {
    officeDialog.removeAttribute('data-busy');
  }
}

export async function openOfficeConvert() {
  if (!await ensureSignedIn()) return;
  officeInput.click();
}

/** Opens a dropped Office file directly. */
export async function convertDroppedOffice(file) {
  if (!await ensureSignedIn()) return;
  void convertOffice(file);
}

addEventListener('pdfstudio-account', () => { envelopes = null; loadedAt = 0; listeners.forEach(listener => listener()); });
