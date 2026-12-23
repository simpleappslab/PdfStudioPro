// PDF Studio Pro: make a signature by drawing, typing or uploading a picture. Saved signatures
// stay on this device and can be reused with one tap.
import {el, icon, readStore, writeStore} from './dom.mjs';

const STORE = 'pdfstudio.signatures';
const SCRIPT = "'Segoe Script', 'Snell Roundhand', 'Bradley Hand', 'Dancing Script', 'Brush Script MT', cursive";
const INKS = [['#14204a', 'Navy'], ['#111111', 'Black'], ['#1f4fd1', 'Blue']];
let resolveChoice = null;
let mode = 'draw';
let ink = INKS[0][0];
let strokes = [];
let upload = null;

const canvas = el('canvas', {class: 'pad-canvas', 'aria-label': 'Draw your signature'});
const hint = el('p', {class: 'pad-hint', text: 'Sign here with your finger, pen or mouse'});
const typed = el('input', {type: 'text', class: 'pad-name', maxlength: '60', placeholder: 'Type your name', 'aria-label': 'Your name', autocomplete: 'name'});
const preview = el('div', {class: 'pad-preview', 'aria-hidden': 'true'});
const file = el('input', {type: 'file', accept: 'image/png,image/jpeg', 'aria-label': 'Signature picture'});
const picture = el('canvas', {class: 'pad-picture', hidden: true});
const savedList = el('div', {class: 'pad-saved'});
const remember = el('input', {type: 'checkbox', checked: true});
const place = el('button', {type: 'button', class: 'primary', text: 'Use signature', disabled: true, onclick: () => void finish()});
const panels = {
  draw: el('div', {class: 'pad-surface'}, canvas, hint),
  type: el('div', {class: 'pad-type'}, typed, preview),
  upload: el('div', {class: 'pad-type'}, el('p', {text: 'Pick a photo or scan of your signature on white paper. The paper is removed for you.'}), file, picture),
};
const tabs = el('div', {class: 'pad-tabs', role: 'tablist'}, ...[['draw', 'Draw'], ['type', 'Type'], ['upload', 'Upload']].map(([id, label]) =>
  el('button', {type: 'button', role: 'tab', 'data-mode': id, text: label, onclick: () => setMode(id)})));
const inks = el('div', {class: 'pad-inks', role: 'radiogroup', 'aria-label': 'Ink colour'}, ...INKS.map(([value, label]) => {
  const button = el('button', {type: 'button', role: 'radio', class: 'swatch', 'data-color': value, 'aria-label': label, title: label, onclick: () => { ink = value; refresh(); }});
  button.style.setProperty('--swatch', value);
  return button;
}));
const dialog = el('dialog', {id: 'signature-pad', 'aria-labelledby': 'pad-heading'},
  el('div', {class: 'pad-head'}, el('h2', {id: 'pad-heading', text: 'Add your signature'}),
    el('button', {type: 'button', class: 'icon-control', 'aria-label': 'Close', onclick: () => dialog.close()}, icon('close'))),
  savedList, tabs, ...Object.values(panels),
  el('div', {class: 'pad-row'}, inks, el('button', {type: 'button', class: 'pad-clear', text: 'Clear', onclick: () => { strokes = []; upload = null; typed.value = ''; file.value = ''; refresh(); }})),
  el('label', {class: 'pad-remember'}, remember, 'Keep on this device for next time'),
  el('div', {class: 'pad-actions'}, el('button', {type: 'button', text: 'Cancel', onclick: () => dialog.close()}), place));
document.getElementById('pdf-app').append(dialog);

function setMode(next) {
  mode = next;
  refresh();
  if (mode === 'type') typed.focus();
}

function drawStrokes(target, width, height, scale, offsetX = 0, offsetY = 0) {
  target.width = Math.round(width * scale);
  target.height = Math.round(height * scale);
  const context = target.getContext('2d');
  context.setTransform(scale, 0, 0, scale, -offsetX * scale, -offsetY * scale);
  context.strokeStyle = context.fillStyle = ink;
  context.lineCap = context.lineJoin = 'round';
  for (const stroke of strokes) {
    if (stroke.length === 1) {
      context.beginPath();
      context.arc(stroke[0].x, stroke[0].y, 1.7, 0, Math.PI * 2);
      context.fill();
    }
    // Slower strokes are thicker, as with a real pen.
    for (let i = 1; i < stroke.length; i++) {
      const before = stroke[i - 2] || stroke[i - 1], from = stroke[i - 1], to = stroke[i];
      context.lineWidth = (from.width + to.width) / 2;
      context.beginPath();
      context.moveTo((before.x + from.x) / 2, (before.y + from.y) / 2);
      context.quadraticCurveTo(from.x, from.y, (from.x + to.x) / 2, (from.y + to.y) / 2);
      if (i === stroke.length - 1) context.lineTo(to.x, to.y);
      context.stroke();
    }
  }
}

function refresh() {
  for (const [id, panel] of Object.entries(panels)) panel.hidden = id !== mode;
  for (const tab of tabs.children) tab.setAttribute('aria-selected', String(tab.dataset.mode === mode));
  for (const swatch of inks.children) swatch.setAttribute('aria-checked', String(swatch.dataset.color === ink));
  inks.hidden = mode === 'upload';
  if (mode === 'draw' && canvas.clientWidth) drawStrokes(canvas, canvas.clientWidth, canvas.clientHeight, devicePixelRatio || 1);
  hint.hidden = strokes.length > 0;
  preview.textContent = typed.value || 'Your name';
  preview.toggleAttribute('data-empty', !typed.value.trim());
  preview.style.color = ink;
  picture.hidden = !upload;
  place.disabled = !(mode === 'draw' ? strokes.length : mode === 'type' ? typed.value.trim() : upload);
}

let stroke = null;
canvas.addEventListener('pointerdown', event => {
  if (!event.isPrimary) return;
  event.preventDefault();
  canvas.setPointerCapture(event.pointerId);
  stroke = [{x: event.offsetX, y: event.offsetY, width: 2.6, time: event.timeStamp}];
  strokes.push(stroke);
  refresh();
});
canvas.addEventListener('pointermove', event => {
  if (!stroke || !event.isPrimary) return;
  const box = canvas.getBoundingClientRect();
  for (const point of event.getCoalescedEvents?.() || [event]) {
    const last = stroke.at(-1);
    const x = point.clientX - box.left, y = point.clientY - box.top;
    const distance = Math.hypot(x - last.x, y - last.y);
    if (distance < 1.5) continue;
    const speed = distance / Math.max(1, point.timeStamp - last.time);
    const wanted = point.pointerType === 'pen' && point.pressure ? 1.2 + point.pressure * 3.4 : Math.max(1.5, 3.6 - speed * 1.1);
    stroke.push({x, y, width: last.width * .7 + wanted * .3, time: point.timeStamp});
  }
  refresh();
});
for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, () => { stroke = null; });
typed.addEventListener('input', refresh);
file.addEventListener('change', async () => {
  const [chosen] = file.files;
  if (!chosen) return;
  try {
    const bitmap = await createImageBitmap(chosen);
    const scale = Math.min(1, 1000 / Math.max(bitmap.width, bitmap.height));
    picture.width = Math.max(1, Math.round(bitmap.width * scale));
    picture.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = picture.getContext('2d', {willReadFrequently: true});
    context.drawImage(bitmap, 0, 0, picture.width, picture.height);
    const image = context.getImageData(0, 0, picture.width, picture.height);
    removePaper(image.data);
    context.putImageData(image, 0, 0);
    upload = picture;
  } catch { upload = null; }
  refresh();
});

/** Turns light paper transparent and keeps the ink. */
export function removePaper(data) {
  const histogram = new Uint32Array(256);
  const light = index => Math.round(data[index] * .3 + data[index + 1] * .59 + data[index + 2] * .11);
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 200) histogram[light(i)]++;
  let seen = 0, total = histogram.reduce((sum, count) => sum + count, 0), paperLevel = 255;
  while (paperLevel > 0 && (seen += histogram[paperLevel]) < total * .5) paperLevel--;
  const clear = paperLevel * .86, solid = paperLevel * .55;
  for (let i = 0; i < data.length; i += 4) {
    const alpha = Math.max(0, Math.min(1, (clear - light(i)) / Math.max(1, clear - solid)));
    data[i + 3] = Math.round(data[i + 3] * alpha);
  }
}

/** The smallest box around the ink, or null for an empty picture. */
export function inkBox({data, width, height}) {
  let left = width, top = height, right = -1, bottom = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (data[(y * width + x) * 4 + 3] < 12) continue;
    left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
  }
  return right < 0 ? null : [left, top, right - left + 1, bottom - top + 1];
}

async function toPicture() {
  let source = el('canvas');
  if (mode === 'draw') drawStrokes(source, canvas.clientWidth, canvas.clientHeight, 3);
  else if (mode === 'upload') source = upload;
  else {
    const context = source.getContext('2d');
    const font = 'italic 120px ' + SCRIPT;
    context.font = font;
    source.width = Math.ceil(context.measureText(typed.value.trim()).width + 120);
    source.height = 260;
    context.font = font;
    context.fillStyle = ink;
    context.textBaseline = 'middle';
    context.fillText(typed.value.trim(), 60, 130);
  }
  const box = inkBox(source.getContext('2d').getImageData(0, 0, source.width, source.height));
  if (!box) return null;
  const out = el('canvas');
  [out.width, out.height] = [box[2], box[3]];
  out.getContext('2d').drawImage(source, ...box, 0, 0, box[2], box[3]);
  const blob = await new Promise(resolve => out.toBlob(resolve, 'image/png'));
  return {bytes: new Uint8Array(await blob.arrayBuffer()), type: 'image/png', width: box[2], height: box[3], url: out.toDataURL('image/png')};
}

function choose(result) {
  const done = resolveChoice;
  resolveChoice = null;
  dialog.close();
  done?.(result);
}
async function finish() {
  const result = await toPicture();
  if (!result) return;
  if (remember.checked && result.url.length < 400_000) {
    const saved = (readStore(STORE) || []).filter(item => item.url !== result.url);
    writeStore(STORE, [{url: result.url, width: result.width, height: result.height}, ...saved].slice(0, 4));
  }
  choose(result);
}
function drawSaved() {
  const saved = (readStore(STORE) || []).filter(item => /^data:image\/png;base64,/.test(item?.url));
  savedList.hidden = !saved.length;
  savedList.replaceChildren(...saved.map((item, index) => el('div', {class: 'pad-saved-item'},
    el('button', {type: 'button', 'aria-label': 'Use saved signature ' + (index + 1), onclick: () => choose({...item, type: 'image/png', bytes: Uint8Array.from(atob(item.url.split(',')[1]), char => char.charCodeAt(0))})},
      el('img', {src: item.url, alt: ''})),
    el('button', {type: 'button', class: 'pad-forget', 'aria-label': 'Delete saved signature ' + (index + 1), onclick: () => { writeStore(STORE, saved.filter(other => other !== item)); drawSaved(); }}, icon('close', 13)))));
}
dialog.addEventListener('close', () => { const done = resolveChoice; resolveChoice = null; done?.(null); });

/** Opens the pad. Resolves to {bytes, type, width, height} or null when closed. */
export function askSignature() {
  strokes = [];
  upload = null;
  file.value = '';
  drawSaved();
  dialog.showModal();
  setMode('draw');
  return new Promise(resolve => { resolveChoice = resolve; });
}
