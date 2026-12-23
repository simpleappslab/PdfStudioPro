// The page a signer opens from their email: review the PDF, fill their fields, sign, finish.
import {inkBounds, initialsOf} from './request-core.mjs';

const $ = id => document.getElementById(id);
const main = $('main');
const token = new URLSearchParams(location.hash.slice(1)).get('t') || '';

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

let config;
async function call(action, body = {}) {
  config ??= await fetch('cloud.json').then(response => response.ok ? response.json() : null).catch(() => null);
  if (!config?.supabaseUrl) throw Error('Signing is not set up on this site.');
  let response;
  try {
    response = await fetch(config.supabaseUrl.replace(/\/+$/, '') + '/functions/v1/signer', {
      method: 'POST', body: JSON.stringify({action, token, ...body}),
      headers: {'Content-Type': 'application/json', apikey: config.supabaseKey},
    });
  } catch {
    throw Error('You seem to be offline. Check your connection and try again.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(data.error || 'Something went wrong. Try again.');
  return data;
}

function card(title, text, ...extra) {
  $('action-bar').hidden = true;
  $('progress').hidden = true;
  main.replaceChildren(el('section', {class: 'card center'}, el('h1', {text: title}), text ? el('p', {text}) : null, ...extra));
  main.querySelector('h1').focus?.();
}

function downloadButton() {
  const button = el('button', {type: 'button', class: 'primary', onclick: async () => {
    button.disabled = true;
    try {
      const {url} = await call('download');
      location.href = url;
    } catch (error) {
      button.after(el('p', {class: 'error', text: error.message}));
    } finally {
      button.disabled = false;
    }
  }}, 'Download the signed PDF');
  return button;
}

const CLOSED = {
  completed: ['All done', 'Everyone has signed. You can download the completed PDF.', true],
  signed: ['You have signed', 'Thanks. We will email you the completed PDF once everyone has signed.'],
  declined: ['Request declined', 'This request was declined, so it can no longer be signed.'],
  cancelled: ['Request cancelled', 'The sender cancelled this request. Contact them if you think this is a mistake.'],
  expired: ['This request has expired', 'Ask the sender to send it again.'],
  waiting: ['Not your turn yet', 'Someone before you still needs to sign. We will email you when it is your turn.'],
};

// ---- Load --------------------------------------------------------------------

let data;
const values = {};
let adopted = {signature: null, initials: null};

async function start() {
  if (!token) { card('This link is incomplete', 'Open the link from your email again. If you copied it, make sure you copied all of it.'); return; }
  try {
    data = await call('open');
  } catch (error) {
    card('We could not open this request', error.message);
    return;
  }
  $('doc-title').textContent = data.envelope.title;
  $('doc-sender').textContent = 'From ' + data.envelope.sender + (data.envelope.senderEmail && data.envelope.senderEmail !== data.envelope.sender ? ' · ' + data.envelope.senderEmail : '');
  document.title = data.envelope.title + ' · Review and sign';
  if (data.state !== 'ready') {
    const [title, text, download] = CLOSED[data.state] || ['This request is closed', ''];
    card(title, text, download ? downloadButton() : null);
    return;
  }
  intro();
}

function intro() {
  const consent = el('input', {type: 'checkbox', id: 'consent'});
  const begin = el('button', {type: 'button', class: 'primary', disabled: true, onclick: () => review()}, 'Review and sign');
  consent.addEventListener('change', () => { begin.disabled = !consent.checked; });
  main.replaceChildren(el('section', {class: 'card intro'},
    el('p', {class: 'eyebrow', text: 'Signature request'}),
    el('h1', {text: data.envelope.sender + ' asked you to sign'}),
    el('p', {class: 'doc-name', text: data.envelope.title}),
    data.envelope.message ? el('blockquote', {text: data.envelope.message}) : null,
    el('ul', {class: 'facts'},
      el('li', {text: data.fields.length === 1 ? '1 field to complete' : data.fields.length + ' fields to complete'}),
      el('li', {text: 'No account needed. About a minute.'})),
    el('label', {class: 'consent', for: 'consent'}, consent,
      el('span', {text: 'I agree to use electronic records and signatures for this document, and I am ' + data.recipient.name + ' (' + data.recipient.email + ').'})),
    el('div', {class: 'intro-actions'}, begin, el('button', {type: 'button', class: 'link', onclick: () => openDecline()}, 'Decline'))));
}

// ---- Review and fill -----------------------------------------------------------

let pdfjs;
const fieldNodes = new Map();

async function review() {
  main.replaceChildren(el('section', {class: 'card center'}, el('div', {class: 'spinner', 'aria-hidden': 'true'}), el('p', {text: 'Loading the document…'})));
  for (const field of data.fields) {
    if (field.kind === 'date') values[field.id] = new Date().toLocaleDateString('en-GB', {day: 'numeric', month: 'short', year: 'numeric'});
    if (field.kind === 'name') values[field.id] = data.recipient.name;
  }
  try {
    pdfjs ??= await import('./vendor/pdfjs/pdf.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('vendor/pdfjs/pdf.worker.mjs', location.href).href;
    const bytes = new Uint8Array(await (await fetch(data.pdfUrl)).arrayBuffer());
    const pdf = await pdfjs.getDocument({
      data: bytes, isEvalSupported: false, enableXfa: false,
      cMapUrl: 'vendor/pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: 'vendor/pdfjs/standard_fonts/',
      iccUrl: 'vendor/pdfjs/iccs/', wasmUrl: 'vendor/pdfjs/wasm/',
    }).promise;
    const pages = el('div', {class: 'pages'});
    main.replaceChildren(pages);
    const width = Math.min(860, main.clientWidth - 16);
    const ratio = Math.min(2, devicePixelRatio || 1);
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      const viewport = page.getViewport({scale: width / page.getViewport({scale: 1}).width});
      const canvas = el('canvas', {'aria-hidden': 'true'});
      canvas.width = Math.floor(viewport.width * ratio);
      canvas.height = Math.floor(viewport.height * ratio);
      canvas.style.width = viewport.width + 'px';
      canvas.style.height = viewport.height + 'px';
      const sheet = el('div', {class: 'sheet', 'aria-label': 'Page ' + number + ' of ' + pdf.numPages, role: 'region'}, canvas);
      sheet.style.width = viewport.width + 'px';
      sheet.style.height = viewport.height + 'px';
      pages.append(sheet);
      for (const field of data.fields.filter(item => item.page === number - 1)) sheet.append(fieldNode(field, viewport));
      void page.render({canvasContext: canvas.getContext('2d'), viewport, transform: ratio === 1 ? null : [ratio, 0, 0, ratio, 0, 0]}).promise;
    }
  } catch {
    card('We could not show this document', 'Refresh the page to try again.');
    return;
  }
  $('action-bar').hidden = false;
  $('progress').hidden = false;
  update();
  nextField();
}

const KIND_LABELS = {signature: 'Sign', initials: 'Initial', date: 'Date', name: 'Name', text: 'Text', checkbox: ''};

function fieldNode(field, viewport) {
  const [a, b] = viewport.convertToViewportPoint(field.x, field.y);
  const [c, d] = viewport.convertToViewportPoint(field.x + field.width, field.y + field.height);
  const node = el('button', {type: 'button', class: 'field', 'data-kind': field.kind, 'data-required': field.required ? '' : null,
    'aria-label': (field.label || KIND_LABELS[field.kind] || field.kind) + (field.required ? ' (required)' : ' (optional)')});
  node.style.left = Math.min(a, c) + 'px';
  node.style.top = Math.min(b, d) + 'px';
  node.style.width = Math.abs(c - a) + 'px';
  node.style.height = Math.abs(d - b) + 'px';
  node.style.fontSize = Math.max(8, Math.min(14, Math.abs(d - b) * 0.55)) + 'px';
  if (field.kind === 'text') {
    const input = el('input', {class: 'field-input', maxlength: '500', 'aria-label': field.label || 'Text', placeholder: field.label || 'Type here'});
    input.addEventListener('input', () => { values[field.id] = input.value.trim() || undefined; update(); });
    const wrap = el('div', {class: 'field', 'data-kind': 'text', 'data-required': field.required ? '' : null}, input);
    wrap.style.cssText = node.style.cssText;
    fieldNodes.set(field.id, wrap);
    return wrap;
  }
  node.addEventListener('click', () => activate(field));
  fieldNodes.set(field.id, node);
  paintField(field);
  return node;
}

function paintField(field) {
  const node = fieldNodes.get(field.id);
  const value = values[field.id];
  node.toggleAttribute('data-filled', value != null);
  if (field.kind === 'signature' || field.kind === 'initials') {
    node.replaceChildren(value ? el('img', {src: value, alt: field.kind === 'signature' ? 'Your signature' : 'Your initials'}) : el('span', {text: KIND_LABELS[field.kind]}));
  } else if (field.kind === 'checkbox') {
    node.setAttribute('role', 'checkbox');
    node.setAttribute('aria-checked', String(value === true));
    node.replaceChildren(el('span', {text: value === true ? '✓' : ''}));
  } else {
    node.replaceChildren(el('span', {text: value ?? KIND_LABELS[field.kind]}));
    node.disabled = true;
  }
}

function activate(field) {
  if (field.kind === 'checkbox') {
    values[field.id] = values[field.id] === true ? undefined : true;
    paintField(field);
    update();
  } else if (field.kind === 'signature' || field.kind === 'initials') {
    if (adopted[field.kind] && values[field.id] == null) {
      values[field.id] = adopted[field.kind];
      paintField(field);
      update();
      nextField();
    } else {
      openPad(field.kind);
    }
  }
}

function missing() {
  return data.fields.filter(field => field.required && values[field.id] == null);
}

function update() {
  const required = data.fields.filter(field => field.required);
  const done = required.length - missing().length;
  $('progress').textContent = done + ' of ' + required.length + ' done';
  $('finish').disabled = missing().length > 0;
  $('next-field').hidden = missing().length === 0;
}

function nextField() {
  const field = missing()[0] || data.fields.find(item => values[item.id] == null);
  if (!field) { $('finish').focus(); return; }
  const node = fieldNodes.get(field.id);
  node.scrollIntoView({block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
  node.classList.add('pulse');
  setTimeout(() => node.classList.remove('pulse'), 1200);
  (node.querySelector('input') || node).focus({preventScroll: true});
}

// ---- Signature pad -------------------------------------------------------------

const pad = $('pad');
const padCanvas = $('pad-canvas');
const preview = $('pad-preview');
const padText = $('pad-text');
let padKind = 'signature';
let mode = 'draw';
let strokes = 0;

function sizeCanvas(canvas, height) {
  const ratio = Math.min(3, devicePixelRatio || 1);
  const width = canvas.parentElement.clientWidth || 480;
  canvas.width = Math.floor(width * ratio);
  canvas.height = Math.floor(height * ratio);
  canvas.style.width = width + 'px';
  canvas.style.height = height + 'px';
  const context = canvas.getContext('2d');
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.strokeStyle = '#1b1f45';
  context.fillStyle = '#1b1f45';
  return context;
}

function setMode(next) {
  mode = next;
  $('tab-draw').setAttribute('aria-selected', String(mode === 'draw'));
  $('tab-type').setAttribute('aria-selected', String(mode === 'type'));
  $('pad-draw').hidden = mode !== 'draw';
  $('pad-type').hidden = mode !== 'type';
  if (mode === 'type') { renderTyped(); padText.focus(); }
}

const SCRIPT_FONT = "italic 44px 'Segoe Script', 'Snell Roundhand', 'Brush Script MT', 'Apple Chancery', cursive";
function renderTyped() {
  const context = sizeCanvas(preview, 110);
  context.font = SCRIPT_FONT;
  context.textBaseline = 'middle';
  const text = padText.value.trim();
  let size = 44;
  while (size > 18 && context.measureText(text).width > preview.clientWidth - 24) {
    size -= 2;
    context.font = SCRIPT_FONT.replace('44px', size + 'px');
  }
  context.fillText(text, 12, 55);
}

function openPad(kind) {
  padKind = kind;
  $('pad-title').textContent = kind === 'signature' ? 'Your signature' : 'Your initials';
  padText.value = kind === 'signature' ? data.recipient.name : initialsOf(data.recipient.name);
  $('tab-type').textContent = 'Type';
  pad.showModal();
  sizeCanvas(padCanvas, 180);
  strokes = 0;
  setMode('draw');
}

let last = null;
padCanvas.addEventListener('pointerdown', event => {
  event.preventDefault();
  padCanvas.setPointerCapture(event.pointerId);
  const rect = padCanvas.getBoundingClientRect();
  last = {x: event.clientX - rect.left, y: event.clientY - rect.top};
  const context = padCanvas.getContext('2d');
  context.lineWidth = event.pointerType === 'pen' ? 1.5 + event.pressure * 2.5 : 2.6;
  context.beginPath();
  context.arc(last.x, last.y, context.lineWidth / 2, 0, Math.PI * 2);
  context.fill();
  strokes++;
});
padCanvas.addEventListener('pointermove', event => {
  if (!last) return;
  const rect = padCanvas.getBoundingClientRect();
  const point = {x: event.clientX - rect.left, y: event.clientY - rect.top};
  const context = padCanvas.getContext('2d');
  if (event.pointerType === 'pen') context.lineWidth = 1.5 + event.pressure * 2.5;
  context.beginPath();
  context.moveTo(last.x, last.y);
  context.quadraticCurveTo(last.x, last.y, (last.x + point.x) / 2, (last.y + point.y) / 2);
  context.lineTo(point.x, point.y);
  context.stroke();
  last = point;
});
for (const type of ['pointerup', 'pointercancel', 'pointerleave']) padCanvas.addEventListener(type, () => { last = null; });

function exportInk(canvas) {
  const context = canvas.getContext('2d');
  const {width, height} = canvas;
  const bounds = inkBounds(context.getImageData(0, 0, width, height).data, width, height, 6);
  if (!bounds) return null;
  const scale = Math.min(1, 600 / bounds.width);
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(bounds.width * scale));
  out.height = Math.max(1, Math.round(bounds.height * scale));
  out.getContext('2d').drawImage(canvas, bounds.x, bounds.y, bounds.width, bounds.height, 0, 0, out.width, out.height);
  return out.toDataURL('image/png');
}

$('tab-draw').addEventListener('click', () => setMode('draw'));
$('tab-type').addEventListener('click', () => setMode('type'));
padText.addEventListener('input', renderTyped);
$('pad-clear').addEventListener('click', () => { sizeCanvas(padCanvas, 180); strokes = 0; });
$('pad-cancel').addEventListener('click', () => pad.close());
$('pad-adopt').addEventListener('click', () => {
  if (mode === 'type') renderTyped();
  const image = mode === 'draw' ? (strokes ? exportInk(padCanvas) : null) : exportInk(preview);
  if (!image) {
    $('pad-adopt').textContent = mode === 'draw' ? 'Draw first' : 'Type first';
    setTimeout(() => { $('pad-adopt').textContent = 'Adopt and sign'; }, 1500);
    return;
  }
  adopted[padKind] = image;
  for (const field of data.fields.filter(item => item.kind === padKind)) {
    values[field.id] = image;
    paintField(field);
  }
  pad.close();
  update();
  nextField();
});

// ---- Finish and decline ---------------------------------------------------------

$('next-field').addEventListener('click', nextField);
$('finish').addEventListener('click', async () => {
  const button = $('finish');
  button.disabled = true;
  button.textContent = 'Signing…';
  try {
    const payload = Object.fromEntries(data.fields.filter(field => ['signature', 'initials', 'text', 'checkbox'].includes(field.kind) && values[field.id] != null)
      .map(field => [field.id, values[field.id]]));
    const result = await call('sign', {values: payload, consent: true});
    if (result.state === 'completed') card('All done', 'You were the last to sign. Everyone will get the completed PDF by email.', downloadButton());
    else card('You have signed', 'Thanks, ' + data.recipient.name.split(' ')[0] + '. We will email you the completed PDF once everyone has signed. You can close this page.');
  } catch (error) {
    button.disabled = false;
    button.textContent = 'Finish';
    $('action-bar').prepend(el('p', {class: 'error', role: 'alert', text: error.message}));
  }
});

const declineDialog = $('decline-dialog');
function openDecline() { declineDialog.showModal(); $('decline-reason').focus(); }
$('decline').addEventListener('click', openDecline);
$('decline-cancel').addEventListener('click', () => declineDialog.close());
$('decline-confirm').addEventListener('click', async () => {
  $('decline-confirm').disabled = true;
  try {
    await call('decline', {reason: $('decline-reason').value});
    declineDialog.close();
    card('You declined', data.envelope.sender + ' has been told. You can close this page.');
  } catch (error) {
    declineDialog.close();
    card('We could not record that', error.message);
  }
});

void start();
