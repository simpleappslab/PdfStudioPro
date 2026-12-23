// PDF Studio Pro: editing directly on the page. Objects (text, drawings, shapes, images,
// highlights, notes), the document's own text and images, and form fields.
import {el, svg, icon, bridge, readStore, writeStore, isTyping} from './dom.mjs';
import {pages, hooks, locate, rectToPage, sameContent, getScale, makeCurrent, isPinching} from './viewer.mjs';
import {mergeRects} from './viewer-core.mjs';
import {
  MARKS, LINE_HEIGHT, TEXT_PAD, bounds, resize, smooth, inkFrom, lineFrom, lineEnds, arrowHead,
  writeObject, readObjects, removeObject, readImage, pageBox,
} from './annot-core.mjs';
import {readPage, groupLines, replaceLine, replaceImage, standardKey} from './content-core.mjs';
import {pdfForm, setField} from './pdf-properties.mjs';
import {askSignature} from './signature-pad.mjs';

const $ = id => document.getElementById(id);
const app = $('pdf-app');
const paper = $('paper');
const reader = $('reader');
const compact = matchMedia('(max-width: 900px)');
const status = message => bridge()?.status(message);
const STYLE_KEY = 'pdfstudio.styles';
const FAMILIES = {
  Helvetica: "'PSP Sans', Arial, Helvetica, sans-serif",
  Times: "'Times New Roman', 'Liberation Serif', Tinos, Times, serif",
  Courier: "'Courier New', 'Liberation Mono', Cousine, monospace",
};
const styles = {
  text: {color: '#14204a', size: 14, font: 'Helvetica', bold: false, italic: false, align: 'left'},
  ink: {color: '#1f4fd1', width: 2}, shape: {color: '#d92d3f', width: 2}, highlight: {color: '#ffe14d'},
  underline: {color: '#1f8a4c'}, strike: {color: '#d92d3f'}, mark: {color: '#14204a', width: 1.8}, note: {color: '#ffd84d'},
  ...readStore(STYLE_KEY),
};
const styleGroup = kind => ({line: 'shape', arrow: 'shape', rect: 'shape', ellipse: 'shape', check: 'mark', cross: 'mark', dot: 'mark'})[kind] || kind;

let objects = [];
let removed = [];
let nextId = 1;
let tool = 'select';
let selected = null;
let editing = null; // {object, node} while typing
let loadedFor = null; // the document bytes the objects were read from
let loading = null;
let ownCommit = null;
const snapshots = new WeakMap();

// ---- Fonts ----------------------------------------------------------------

const encoders = new Map();
async function standardFont(family, bold, italic) {
  const key = standardKey(family, bold, italic);
  if (!encoders.has(key)) {
    const {lib} = bridge();
    const doc = await lib.PDFDocument.create();
    encoders.set(key, await doc.embedFont(lib.StandardFonts[key]));
  }
  return [key, encoders.get(key)];
}
const canEncode = (font, text) => { try { font.encodeText(text); return true; } catch { return false; } };
const fontFiles = new Map();
async function fontFile(name) {
  if (!fontFiles.has(name)) {
    fontFiles.set(name, fetch(new URL(name, import.meta.url)).then(response => {
      if (!response.ok) throw Error('A font needed for this text could not be loaded.');
      return response.arrayBuffer();
    }));
    fontFiles.get(name).catch(() => fontFiles.delete(name));
  }
  return fontFiles.get(name);
}
/** Returns embed(text, {family, bold, italic}) for one document; it falls back to a wider font when needed. */
function fontEmbedder(doc) {
  const cache = new Map();
  const embed = async (key, make) => { if (!cache.has(key)) cache.set(key, await make()); return cache.get(key); };
  return async (text, {family = 'Helvetica', bold = false, italic = false}) => {
    const {lib} = bridge();
    const [key, probe] = await standardFont(family, bold, italic);
    if (canEncode(probe, text)) return embed(key, () => doc.embedFont(lib.StandardFonts[key]));
    doc.registerFontkit(globalThis.fontkit);
    const face = bold ? (italic ? 'BoldItalic' : 'Bold') : italic ? 'Italic' : 'Regular';
    for (const file of ['vendor/pdfjs/standard_fonts/LiberationSans-' + face + '.ttf', 'vendor/ocr/devanagari.woff']) {
      const font = await embed(file, async () => doc.embedFont(await fontFile(file), {subset: true}));
      font.known ??= new Set(font.getCharacterSet());
      if ([...text].every(char => font.known.has(char.codePointAt(0)))) return font;
    }
    const bad = [...text].find(char => !canEncode(probe, char));
    throw Error('“' + bad + '” is not in the fonts this app can save yet. Remove it and try again.');
  };
}

// ---- Text layout ----------------------------------------------------------

const ruler = document.createElement('canvas').getContext('2d');
const cssFont = object => (object.italic ? 'italic ' : '') + (object.bold ? '700 ' : '400 ') + object.size + 'px ' + FAMILIES[object.font];
function wrapText(object, width) {
  ruler.font = cssFont(object);
  const lines = [];
  for (const paragraph of object.text.split('\n')) {
    if (width === Infinity) { lines.push(paragraph); continue; }
    let line = '';
    for (let word of paragraph.split(/(?<=\s)/)) {
      if (ruler.measureText((line + word).trimEnd()).width <= width) { line += word; continue; }
      if (line) { lines.push(line.trimEnd()); line = ''; }
      while (ruler.measureText(word.trimEnd()).width > width && word.length > 1) {
        let cut = word.length - 1;
        while (cut > 1 && ruler.measureText(word.slice(0, cut)).width > width) cut--;
        lines.push(word.slice(0, cut));
        word = word.slice(cut);
      }
      line = word;
    }
    lines.push(line.trimEnd());
  }
  return lines;
}
function layoutText(object) {
  object.lines = wrapText(object, object.auto ? Infinity : object.w - TEXT_PAD * 2 + .5);
  if (object.auto) {
    const width = Math.max(object.size * .6, ...object.lines.map(line => ruler.measureText(line).width)) + TEXT_PAD * 2 + 1;
    // Keep the edge the text is aligned to where it is.
    const grow = width - object.w;
    if (object.align === 'center') object.x -= grow / 2; else if (object.align === 'right') object.x -= grow;
    object.w = width;
  }
  object.h = object.lines.length * object.size * LINE_HEIGHT + TEXT_PAD * 2;
}

// ---- Drawing objects on screen --------------------------------------------

const pathOf = segments => segments.map((part, index) => index ? 'C' + part.map(value => value.toFixed(2)).join(' ') : 'M' + part.map(value => value.toFixed(2)).join(' ')).join('');
function picture(object) {
  const {w, h} = object;
  const root = svg('svg', {viewBox: `0 0 ${w} ${h}`, width: w, height: h, class: 'obj-art'});
  const line = {fill: 'none', stroke: object.color, 'stroke-width': object.width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round'};
  if (object.kind === 'ink') {
    const sx = w / object.vw, sy = h / object.vh;
    for (const path of object.paths) root.append(svg('path', {...line, d: pathOf(smooth(path.map(([x, y]) => [x * sx, y * sy])))}));
  } else if (object.kind === 'line' || object.kind === 'arrow') {
    const ends = lineEnds(object);
    let d = `M${ends[0]}L${ends[1]}`;
    if (object.kind === 'arrow') { const [a, b] = arrowHead(ends, object.width); d += `M${a}L${ends[1]}L${b}`; }
    root.append(svg('path', {...line, d}));
  } else if (object.kind === 'rect' || object.kind === 'ellipse') {
    const inset = (object.width || 0) / 2;
    const paint = {fill: object.fill || 'none', stroke: object.width ? object.color : 'none', 'stroke-width': object.width};
    root.append(object.kind === 'rect' ? svg('rect', {...paint, x: inset, y: inset, width: Math.max(0, w - inset * 2), height: Math.max(0, h - inset * 2)})
      : svg('ellipse', {...paint, cx: w / 2, cy: h / 2, rx: Math.max(0, w / 2 - inset), ry: Math.max(0, h / 2 - inset)}));
  } else if (object.kind === 'note') {
    root.append(svg('path', {d: `M1 1H${w - 1}V${h - 5}H${w / 2}L${w * .3} ${h - 1}V${h - 5}H1Z`, fill: object.color, stroke: '#594d1a', 'stroke-width': 1}),
      svg('path', {d: `M${w * .22} ${h * .32}H${w * .78}M${w * .22} ${h * .5}H${w * .78}`, stroke: '#594d1a', 'stroke-width': 1}));
  }
  return root;
}
function placeNode(node, object) {
  Object.assign(node.style, {left: object.x + 'px', top: object.y + 'px', width: object.w + 'px', height: object.h + 'px', transform: object.r ? `rotate(${object.r}deg)` : ''});
}
function objectNode(object) {
  if (MARKS.has(object.kind)) {
    const node = el('div', {class: 'obj obj-mark', 'data-id': object.id, 'data-kind': object.kind});
    for (const [x, y, w, h] of object.quads) {
      const bar = el('span');
      const thick = Math.max(.8, h * .06);
      if (object.kind === 'highlight') Object.assign(bar.style, {left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px', background: object.color});
      else Object.assign(bar.style, {left: x + 'px', top: y + h * (object.kind === 'underline' ? .93 : .55) - thick / 2 + 'px', width: w + 'px', height: thick + 'px', background: object.color});
      node.append(bar);
    }
    return node;
  }
  const node = el('div', {class: 'obj', 'data-id': object.id, 'data-kind': object.kind, 'aria-label': object.kind === 'note' ? 'Note: ' + (object.text || 'empty') : null});
  placeNode(node, object);
  if (object.kind === 'text') {
    const text = el('div', {class: 'obj-text', text: (object.lines || [object.text]).join('\n')});
    Object.assign(text.style, {font: cssFont(object), lineHeight: String(LINE_HEIGHT), color: object.color, textAlign: object.align, background: object.fill || ''});
    node.append(text);
  } else if (object.kind === 'image') node.append(el('img', {src: object.image?.url || '', alt: '', draggable: 'false'}));
  else node.append(picture(object));
  if (object.opacity && object.opacity < 1) node.firstChild.style.opacity = object.opacity;
  return node;
}
function drawPage(view) {
  const own = objects.filter(object => object.page === view.index);
  const keep = editing?.object.page === view.index ? editing.node : null;
  const nodes = own.filter(object => !MARKS.has(object.kind)).map(object => keep && editing.object === object ? keep : objectNode(object));
  view.marks.replaceChildren(...own.filter(object => MARKS.has(object.kind)).map(objectNode));
  // Replacing a focused node would end typing, so leave it where it is.
  if (keep) { for (const node of [...view.objects.children]) if (node !== keep) node.remove(); for (const node of nodes) if (node !== keep) keep.before(node); }
  else view.objects.replaceChildren(...nodes);
  if (selected?.page === view.index) drawFrame();
  if (tool === 'textedit') void drawLines(view);
}
const drawAll = () => { for (const view of pages) drawPage(view); };
const redraw = object => { const view = pages[object.page - 1]; if (view) drawPage(view); };

// ---- Loading and saving objects -------------------------------------------

const APP_TYPES = new Set(['FreeText', 'Ink', 'Line', 'Square', 'Circle', 'Highlight', 'Underline', 'StrikeOut', 'Stamp', 'Text']);
const copyObject = object => ({...object});
const annotationId = ref => ref.objectNumber + 'R' + (ref.generationNumber || '');

function hideFromCanvas() {
  // The page canvas skips what this layer draws itself.
  const storage = bridge().viewer.annotationStorage;
  for (const object of objects) if (object.ref) storage.setValue(annotationId(object.ref), {noView: true});
}
async function imageFrom(doc, ref) {
  const raw = readImage(bridge().lib, doc, ref);
  if (!raw) return null;
  if (raw.jpeg) return {type: 'image/jpeg', bytes: raw.jpeg, url: URL.createObjectURL(new Blob([raw.jpeg], {type: 'image/jpeg'}))};
  const canvas = el('canvas');
  canvas.width = raw.width;
  canvas.height = raw.height;
  canvas.getContext('2d').putImageData(new ImageData(raw.rgba, raw.width, raw.height), 0, 0);
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  return {type: 'image/png', bytes: new Uint8Array(await blob.arrayBuffer()), url: URL.createObjectURL(blob)};
}
async function loadObjects() {
  const studio = bridge();
  const {data, lib} = studio;
  if (loadedFor === data) return;
  loading ??= (async () => {
    const doc = await studio.engine.open(data);
    const found = [];
    for (const [index, page] of doc.getPages().entries()) {
      for (const object of readObjects(lib, doc, page)) {
        if (object.kind === 'image') object.image = await imageFrom(doc, object.imageRef);
        if (object.kind === 'text' && (!object.font || !FAMILIES[object.font])) object.font = 'Helvetica';
        found.push({...object, id: nextId++, page: index + 1});
      }
    }
    if (bridge().data !== data) return;
    objects = [...found, ...objects.filter(object => !object.ref)];
    loadedFor = data;
    snapshots.set(data, found.map(copyObject));
    hideFromCanvas();
    drawAll();
  })().finally(() => { loading = null; });
  await loading;
}

hooks.document = ({fresh}) => {
  const {data} = bridge();
  linesFor = null;
  if (fresh) { finishText(); setTool('select'); objects = []; removed = []; pendingForm.clear(); }
  if (ownCommit === data) { loadedFor = data; hideFromCanvas(); return; }
  select(null);
  const known = snapshots.get(data);
  objects = known ? known.map(copyObject) : [];
  removed = [];
  loadedFor = known ? data : null;
  if (known) hideFromCanvas();
  drawAll();
};
hooks.beforeRender = async view => {
  if (loadedFor !== bridge().data && view.annotations.some(item => APP_TYPES.has(item.subtype))) await loadObjects();
};
hooks.rendered = view => { drawPage(view); drawForm(view); };
hooks.layout = () => { placeBar(); };

function touch(object) {
  object.dirty = true;
  scheduleCommit();
}
let commitTimer;
// The engine's own drawing tools lose a stroke when the document changes under them.
let pressed = false;
document.addEventListener('pointerdown', event => { pressed = event.target.id === 'markup'; }, true);
for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, () => { pressed = false; }, true);
function scheduleCommit() {
  app.toggleAttribute('data-pending', true);
  clearTimeout(commitTimer);
  commitTimer = setTimeout(() => {
    if (drag || pressed || bridge().busy) scheduleCommit();
    else void bridge().run(async () => {});
  }, 450);
}
const hasPending = () => removed.length > 0 || pendingForm.size > 0 || objects.some(object => object.dirty) || Boolean(editing);

/** Saves without disturbing redactions that are marked but not yet exported, or an engine tool in use. */
async function changeQuietly(data) {
  const studio = bridge();
  // Keep the list itself, not a copy: a region can be drawn while the save is running.
  const {tool: engineTool, regions: marked} = studio;
  await studio.change(data);
  if (marked.length && marked !== studio.regions) { studio.regions.push(...marked); studio.regionsChanged(); }
  if (engineTool && engineTool !== 'signature') studio.setTool(engineTool);
}
async function commitObjects() {
  const work = objects.filter(object => object.dirty);
  if (!work.length && !removed.length) return;
  const studio = bridge();
  const {lib, data: previous} = studio;
  const gone = removed;
  removed = [];
  for (const object of work) object.dirty = false;
  try {
    const doc = await studio.engine.open(previous);
    const embed = fontEmbedder(doc);
    for (const object of gone) if (object.ref) removeObject(lib, doc, doc.getPage(object.page - 1), object.ref);
    for (const object of work) {
      const copy = copyObject(object);
      object.ref = await writeObject(lib, doc, doc.getPage(object.page - 1), copy, {
        fontFor: (line, {font, bold, italic}) => embed(line, {family: font, bold, italic}),
      });
      object.imageRef = copy.imageRef;
    }
    const data = await doc.save({updateFieldAppearances: false, objectsPerTick: 400});
    snapshots.set(data, objects.map(copyObject));
    sameContent(previous, data);
    ownCommit = data;
    try { await changeQuietly(data); } finally { ownCommit = null; }
  } catch (error) {
    if (bridge().data === previous) {
      // Nothing was saved: go back to what the document holds.
      objects = (snapshots.get(previous) || []).map(copyObject);
      loadedFor = snapshots.has(previous) ? previous : null;
      select(null);
      drawAll();
      if (!loadedFor) void loadObjects().catch(() => {});
    }
    throw error;
  }
}
async function savePending() {
  clearTimeout(commitTimer);
  finishText();
  await commitForm();
  await commitObjects();
  app.toggleAttribute('data-pending', false);
}
bridge().beforeOperation.add(savePending);
window.addEventListener('beforeunload', event => { if (hasPending()) { event.preventDefault(); event.returnValue = ''; } });

function add(object) {
  object.id = nextId++;
  objects.push(object);
  touch(object);
  redraw(object);
  return object;
}
function remove(object) {
  objects = objects.filter(item => item !== object);
  removed.push(object);
  if (selected === object) select(null);
  redraw(object);
  scheduleCommit();
}

// ---- Selection ------------------------------------------------------------

const frame = el('div', {class: 'obj-frame'}, ...['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w', 'rotate'].map(handle => el('i', {'data-handle': handle})));
function drawFrame() {
  for (const node of reader.querySelectorAll('.page-objects > .obj[data-selected]')) if (Number(node.dataset.id) !== selected?.id) node.removeAttribute('data-selected');
  if (selected) reader.querySelector(`.page-objects > .obj[data-id="${selected.id}"]`)?.setAttribute('data-selected', '');
  if (!selected || MARKS.has(selected.kind)) {
    frame.remove();
    for (const node of reader.querySelectorAll('.obj-mark[data-selected]')) node.removeAttribute('data-selected');
    if (selected) reader.querySelector(`.obj-mark[data-id="${selected.id}"]`)?.setAttribute('data-selected', '');
    placeBar();
    return;
  }
  placeNode(frame, selected);
  frame.dataset.kind = selected.kind;
  // Handles would cover a small object, so they move outside it.
  frame.toggleAttribute('data-small', Math.min(selected.w, selected.h) * getScale() < 48);
  frame.toggleAttribute('data-typing', editing?.object === selected);
  const view = pages[selected.page - 1];
  view?.objects.append(frame);
  placeBar();
}
function select(object) {
  if (selected === object) return;
  if (editing && editing.object !== object) finishText();
  selected = object;
  drawFrame();
  drawBar();
}
export const getSelected = () => selected;

// ---- Style bar ------------------------------------------------------------

const bar = el('div', {id: 'object-bar', role: 'toolbar', 'aria-label': 'Style', hidden: true});
app.append(bar);
const COLORS = ['#14204a', '#111111', '#d92d3f', '#e8730c', '#1f8a4c', '#1f4fd1', '#7a3fd1'];
const HIGHLIGHTS = ['#ffe14d', '#9df0a5', '#9bdcff', '#ffb3d1', '#ffc78a'];

function barTarget() {
  if (selected) return {kind: selected.kind, value: selected};
  if (editingLine) return {kind: 'line-edit', value: editingLine.style};
  const kind = styleGroup(tool);
  return ['ink', 'shape', 'highlight', 'text', 'mark', 'note'].includes(kind) ? {kind: tool, value: styles[kind], tool: true} : null;
}
function applyStyle(change) {
  if (editingLine && !selected) { Object.assign(editingLine.style, change); editingLine.update(); drawBar(); return; }
  if (selected) {
    if (selected.kind === 'pageimage') return;
    Object.assign(selected, change);
    if (selected.kind === 'text') {
      if (editing) Object.assign(editing.node.firstChild.style, {font: cssFont(selected), lineHeight: String(LINE_HEIGHT), color: selected.color, textAlign: selected.align, background: selected.fill || ''});
      layoutText(selected);
      if (editing) placeNode(editing.node, selected);
    }
    touch(selected);
    redraw(selected);
    drawFrame();
  }
  const group = styleGroup(selected?.kind || tool);
  if (styles[group]) {
    const known = Object.fromEntries(Object.entries(change).filter(([key]) => key !== 'fill'));
    styles[group] = {...styles[group], ...known};
    writeStore(STYLE_KEY, styles);
  }
  drawBar();
}
const press = (name, label, pressed, action) => {
  const node = el('button', {type: 'button', class: 'bar-button', 'aria-label': label, title: label, 'aria-pressed': pressed === undefined ? null : String(pressed), onclick: action}, icon(name));
  node.addEventListener('pointerdown', event => event.preventDefault());
  return node;
};
function drawBar() {
  const target = barTarget();
  bar.hidden = !target;
  if (!target) return;
  const {kind, value} = target;
  const parts = [];
  if (kind === 'pageimage') parts.push(el('span', {class: 'bar-label', text: 'Image'}));
  else if (kind !== 'image') {
    const palette = kind === 'highlight' || kind === 'note' ? HIGHLIGHTS : COLORS;
    parts.push(el('div', {class: 'bar-colors', role: 'group', 'aria-label': 'Colour'}, ...palette.map(color => {
      const node = el('button', {type: 'button', class: 'swatch', 'aria-label': 'Colour ' + color, 'aria-pressed': String(value.color === color), onclick: () => applyStyle({color})});
      node.style.setProperty('--swatch', color);
      node.addEventListener('pointerdown', event => event.preventDefault());
      return node;
    }), el('label', {class: 'swatch swatch-custom', title: 'Any colour'}, el('input', {type: 'color', value: value.color, 'aria-label': 'Any colour', oninput: event => applyColor(event.target.value)}))));
  }
  if (kind === 'text' || kind === 'line-edit') {
    const step = amount => applyStyle({size: Math.max(4, Math.min(200, Math.round((value.size + amount) * 10) / 10))});
    parts.push(el('div', {class: 'bar-group'}, press('minus', 'Smaller', undefined, () => step(value.size > 24 ? -4 : -1)),
      el('output', {class: 'bar-size', text: String(Math.round(value.size * 10) / 10)}), press('plus', 'Larger', undefined, () => step(value.size >= 24 ? 4 : 1))));
    const family = el('select', {'aria-label': 'Font', onchange: event => applyStyle(kind === 'text' ? {font: event.target.value} : {family: event.target.value})},
      ...(kind === 'line-edit' ? [['', 'Original font']] : []).concat([['Helvetica', 'Sans'], ['Times', 'Serif'], ['Courier', 'Mono']])
        .map(([id, label]) => el('option', {value: id, text: label, selected: (value.font ?? value.family ?? '') === id})));
    parts.push(family);
    if (kind === 'text' || value.family) parts.push(el('div', {class: 'bar-group'}, press('bold', 'Bold', Boolean(value.bold), () => applyStyle({bold: !value.bold})), press('italic', 'Italic', Boolean(value.italic), () => applyStyle({italic: !value.italic}))));
    if (kind === 'text') {
      const next = {left: 'center', center: 'right', right: 'left'}[value.align || 'left'];
      parts.push(press(value.align || 'left', 'Align: ' + (value.align || 'left'), undefined, () => applyStyle({align: next})));
    }
  }
  if (['ink', 'line', 'arrow', 'rect', 'ellipse'].includes(kind)) {
    parts.push(el('div', {class: 'bar-group', role: 'group', 'aria-label': 'Thickness'}, ...[1, 2, 4, 8].map(width => {
      const node = el('button', {type: 'button', class: 'bar-button bar-width', 'aria-label': 'Thickness ' + width, 'aria-pressed': String(value.width === width), onclick: () => applyStyle({width})}, el('i'));
      node.style.setProperty('--line', Math.max(1.5, width) + 'px');
      return node;
    })));
  }
  if (selected && (kind === 'rect' || kind === 'ellipse' || kind === 'text')) parts.push(press('fill', value.fill ? 'Remove fill' : 'Fill', Boolean(value.fill), () => applyStyle({fill: value.fill ? null : kind === 'text' ? '#ffffff' : value.color === '#111111' ? '#ffffff' : '#fff3b0'})));
  if (editingLine && !selected) {
    parts.push(press('trash', 'Delete this text', undefined, () => { editingLine.input.textContent = ''; void editingLine.finish(true); }),
      el('button', {type: 'button', class: 'primary bar-done', text: 'Done', onclick: () => void editingLine.finish(true)}));
  } else if (selected) {
    if (kind === 'note') parts.push(press('textedit', 'Edit note', undefined, () => openNote(selected)));
    if (kind === 'text' && !editing) parts.push(press('textedit', 'Edit text', undefined, () => editText(selected)));
    if (kind !== 'pageimage' && !MARKS.has(kind)) parts.push(press('copy', 'Duplicate', undefined, duplicate));
    parts.push(press('trash', 'Delete', undefined, () => deleteSelected()));
  }
  bar.replaceChildren(...parts);
  placeBar();
}
// The colour picker fires many times while dragging: keep it open and update in place.
function applyColor(color) {
  if (selected) { selected.color = color; if (editing) editing.node.firstChild.style.color = color; touch(selected); redraw(selected); drawFrame(); }
  else if (editingLine) { editingLine.style.color = color; editingLine.update(); }
  const group = styleGroup(selected?.kind || tool);
  if (styles[group]) { styles[group] = {...styles[group], color}; writeStore(STYLE_KEY, styles); }
}
// iPhones slide the keyboard over the page without resizing it.
const keyboardHeight = () => { const view = globalThis.visualViewport; return view && view.scale < 1.05 ? Math.max(0, innerHeight - view.offsetTop - view.height) : 0; };
for (const type of ['resize', 'scroll']) globalThis.visualViewport?.addEventListener(type, () => placeBar());
function placeBar() {
  if (bar.hidden) return;
  const anchor = editingLine?.box || (selected && (MARKS.has(selected.kind) ? reader.querySelector(`.obj-mark[data-id="${selected.id}"] span`) : frame.isConnected ? frame : null));
  if (compact.matches || !anchor) { bar.dataset.dock = ''; bar.style.left = bar.style.top = ''; bar.style.bottom = Math.max(innerHeight - paper.getBoundingClientRect().bottom, keyboardHeight()) + 10 + 'px'; return; }
  delete bar.dataset.dock;
  bar.style.bottom = '';
  const target = anchor.getBoundingClientRect(), area = paper.getBoundingClientRect();
  const width = bar.offsetWidth, height = bar.offsetHeight;
  let top = target.top - height - 34;
  if (top < area.top + 6) top = Math.min(target.bottom + 14, area.bottom - height - 10);
  if (top < area.top + 6) top = area.top + 6;
  bar.style.left = Math.max(area.left + 8, Math.min(area.right - width - 8, target.left + target.width / 2 - width / 2)) + 'px';
  bar.style.top = top + 'px';
}
paper.addEventListener('scroll', () => { placeBar(); placeTextBar(); }, {passive: true});
window.addEventListener('resize', placeBar);

function duplicate() {
  if (!selected || MARKS.has(selected.kind) || selected.kind === 'pageimage') return;
  finishText();
  const copy = copyObject(selected);
  delete copy.ref;
  copy.x += 12;
  copy.y += 12;
  select(add(copy));
}
function deleteSelected() {
  if (!selected) return;
  if (selected.kind === 'pageimage') { const target = selected; select(null); void editPageImage(target, null); return; }
  const target = selected;
  if (editing) { editing.node.firstChild.blur(); editing = null; }
  remove(target);
  status('Deleted. Undo brings it back.');
}

// ---- Text objects ---------------------------------------------------------

function editText(object) {
  if (editing?.object === object) return;
  finishText();
  select(object);
  const node = reader.querySelector(`.obj[data-id="${object.id}"]`);
  if (!node) return;
  const text = node.firstChild;
  text.textContent = object.text;
  text.contentEditable = 'plaintext-only';
  if (text.contentEditable !== 'plaintext-only') text.contentEditable = 'true';
  text.spellcheck = true;
  text.setAttribute('role', 'textbox');
  text.setAttribute('aria-label', 'Text');
  node.dataset.editing = '';
  editing = {object, node, before: object.text};
  text.style.whiteSpace = object.auto ? 'pre' : 'pre-wrap';
  text.oninput = () => {
    object.text = readText(text);
    layoutText(object);
    placeNode(node, object);
    placeNode(frame, object);
    placeBar();
  };
  text.onpaste = event => {
    event.preventDefault();
    document.execCommand('insertText', false, event.clipboardData.getData('text/plain'));
  };
  text.onblur = event => { if (!bar.contains(event.relatedTarget)) setTimeout(() => { if (editing?.object === object && document.activeElement !== text && !bar.contains(document.activeElement)) finishText(); }, 0); };
  drawFrame();
  text.focus({preventScroll: true});
  const range = document.createRange();
  range.selectNodeContents(text);
  getSelection().removeAllRanges();
  getSelection().addRange(range);
  if (!object.text) range.collapse(false);
  drawBar();
}
const readText = node => node.innerText.replace(/\r/g, '').replace(/\u00a0/g, ' ').replace(/\n$/, '');
function finishText() {
  if (!editing) return;
  const {object, node, before} = editing;
  object.text = readText(node.firstChild).replace(/\s+$/, '');
  editing = null;
  if (!object.text) {
    if (object.ref) remove(object);
    else { objects = objects.filter(item => item !== object); if (selected === object) select(null); redraw(object); }
    return;
  }
  layoutText(object);
  if (object.text !== before || !object.ref) touch(object);
  redraw(object);
  drawBar();
}
function newText(view, x, y, extra = {}) {
  const style = styles.text;
  const object = {kind: 'text', page: view.index, x, y: y - style.size * LINE_HEIGHT / 2, w: 0, h: 0, r: (360 - view.rotation) % 360, text: '', auto: true, ...style, ...extra};
  layoutText(object);
  if (object.r) {
    // On a turned page the box turns about its centre, so start it centred on the click.
    object.x = x - object.w / 2;
    object.y = y - object.h / 2;
  }
  object.id = nextId++;
  objects.push(object);
  redraw(object);
  editText(object);
}

// ---- Notes ----------------------------------------------------------------

const noteText = el('textarea', {rows: '5', maxlength: '5000', placeholder: 'Write a note…', 'aria-label': 'Note'});
const noteDialog = el('dialog', {id: 'note-dialog', 'aria-label': 'Note'}, el('h2', {text: 'Note'}), noteText,
  el('div', {class: 'pad-actions'}, el('button', {type: 'button', text: 'Delete', onclick: () => noteDialog.close('delete')}), el('button', {type: 'button', class: 'primary', text: 'Done', onclick: () => noteDialog.close('save')})));
app.append(noteDialog);
let noteTarget = null;
function openNote(object) {
  noteTarget = object;
  noteText.value = object.text || '';
  noteDialog.returnValue = 'save';
  noteDialog.showModal();
  noteText.focus();
}
noteDialog.addEventListener('close', () => {
  const object = noteTarget;
  noteTarget = null;
  if (!object) return;
  const text = noteText.value.trim();
  if (noteDialog.returnValue === 'delete' || !text && !object.text) { remove(object); return; }
  if (text !== object.text) { object.text = text; touch(object); redraw(object); }
});

// ---- Tools ----------------------------------------------------------------

const DRAG_TOOLS = new Set(['rect', 'ellipse', 'line', 'arrow']);
const TOOL_HELP = {
  text: 'Click where the text should go.', textedit: 'Click any text on the page to change it. Images can be moved too.',
  ink: 'Draw on the page.', highlight: 'Drag across text to highlight it.', note: 'Click where the note should go.',
  rect: 'Drag to draw a rectangle.', ellipse: 'Drag to draw an ellipse.', line: 'Drag to draw a line.', arrow: 'Drag to draw an arrow.',
  check: 'Click to place a tick.', cross: 'Click to place a cross.', dot: 'Click to place a dot.',
};
export function setTool(next) {
  if (editingLine) void editingLine.finish(true);
  finishText();
  if (next !== 'select' && bridge()?.tool) bridge().setTool('');
  tool = next;
  reader.dataset.tool = tool;
  inkRun = null;
  select(null);
  for (const button of document.querySelectorAll('[data-edit-tool]')) button.setAttribute('aria-pressed', String(button.dataset.editTool === tool || button.dataset.editTool === 'shapes' && DRAG_TOOLS.has(tool) || button.dataset.editTool === 'marks' && ['check', 'cross', 'dot'].includes(tool)));
  drawBar();
  if (TOOL_HELP[tool]) status(matchMedia('(pointer: coarse)').matches ? TOOL_HELP[tool].replace(/^Click/, 'Tap') : TOOL_HELP[tool]);
  if (tool === 'textedit') for (const view of pages) if (view.canvas) void drawLines(view);
  if (tool !== 'textedit') for (const node of reader.querySelectorAll('.edit-lines')) node.remove();
  app.dispatchEvent(new CustomEvent('pdf-edit-tool', {detail: {tool}}));
}
export const getTool = () => tool;
app.addEventListener('pdf-engine-tool', () => {
  if (tool !== 'select') setTool('select'); else select(null);
  if (hasPending() && !bridge().busy) queueMicrotask(() => void bridge().run(async () => {}));
});

const GLYPH_MARKS = {check: [[[0, 7], [4, 11], [12, 0]]], cross: [[[0, 0], [10, 10]], [[10, 0], [0, 10]]], dot: [[[0, 0], [.4, .4]]]};
function placeMark(kind, view, x, y) {
  const width = kind === 'dot' ? 7 : styles.mark.width;
  const object = inkFrom(GLYPH_MARKS[kind], {color: styles.mark.color, width});
  add({...object, page: view.index, r: (360 - view.rotation) % 360, x: x - object.w / 2, y: y - object.h / 2});
}

/** The page nearest the middle of the screen, and the middle of its visible part. */
function visibleSpot() {
  const area = paper.getBoundingClientRect();
  const view = pages[(bridge().page || 1) - 1];
  const box = view.node.getBoundingClientRect();
  const x = (Math.max(box.left, area.left) + Math.min(box.right, area.right)) / 2;
  const y = (Math.max(box.top, area.top) + Math.min(box.bottom, area.bottom)) / 2;
  return locate({clientX: x, clientY: y}, view);
}
function placeImage(image, {width, spot = visibleSpot(), box} = {}) {
  const {view} = spot;
  let w = Math.min(width || Math.min(view.width * .5, image.width * .75), view.width * .9), h = w * image.height / image.width;
  if (h > view.height * .8) { h = view.height * .8; w = h * image.width / image.height; }
  let {x, y} = spot;
  if (box) {
    const scale = Math.min(box[2] / image.width, box[3] / image.height) * .92;
    [w, h] = [image.width * scale, image.height * scale];
    [x, y] = [box[0] + box[2] / 2, box[1] + box[3] / 2];
  }
  setTool('select');
  select(add({kind: 'image', page: view.index, x: x - w / 2, y: y - h / 2, w, h, r: (360 - view.rotation) % 360,
    image: {type: image.type, bytes: image.bytes, url: URL.createObjectURL(new Blob([image.bytes], {type: image.type}))}}));
}
export async function sign(box, spot) {
  setTool('select');
  const image = await askSignature();
  if (!image) return;
  placeImage(image, {width: 150, box, spot});
  status('Drag your signature into place. Drag a corner to resize it.');
}
const imageInput = el('input', {type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', hidden: true});
app.append(imageInput);
export const addImage = () => imageInput.click();
imageInput.addEventListener('change', () => {
  const [file] = imageInput.files;
  imageInput.value = '';
  if (file) void insertImage(file);
});
export async function insertImage(file) {
  try {
    if (file.size > 25 * 1024 * 1024) throw Error('Use an image up to 25 MB.');
    const bitmap = await createImageBitmap(file, {imageOrientation: 'from-image'});
    const limit = Math.min(1, 2600 / Math.max(bitmap.width, bitmap.height));
    let bytes = new Uint8Array(await file.arrayBuffer()), type = file.type;
    let {width, height} = bitmap;
    // Phone photos carry a rotation that PDFs ignore, and other formats cannot be stored as they are.
    if (type !== 'image/png' || limit < 1) {
      const canvas = el('canvas');
      width = canvas.width = Math.round(bitmap.width * limit);
      height = canvas.height = Math.round(bitmap.height * limit);
      canvas.getContext('2d').drawImage(bitmap, 0, 0, width, height);
      type = type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
      bytes = new Uint8Array(await (await new Promise(resolve => canvas.toBlob(resolve, type, .9))).arrayBuffer());
    }
    placeImage({bytes, type, width, height});
  } catch (error) { status(error.message || 'This image could not be read.'); }
}

// ---- Pointer handling -----------------------------------------------------

let drag = null;
let inkRun = null;
const preview = el('div', {class: 'obj-preview'});

const objectAt = target => { if (target === frame) return selected; const id = Number(target.closest?.('.obj')?.dataset.id); return objects.find(object => object.id === id) || null; };

function snap(object, dx, dy) {
  const view = pages[object.page - 1];
  const reach = 5 / getScale();
  const box = bounds({...object, x: object.x + dx, y: object.y + dy});
  const others = objects.filter(item => item !== object && item.page === object.page && !MARKS.has(item.kind)).map(bounds);
  const lines = {x: [view.width / 2, ...others.flatMap(b => [b[0], (b[0] + b[2]) / 2, b[2]])], y: [view.height / 2, ...others.flatMap(b => [b[1], (b[1] + b[3]) / 2, b[3]])]};
  const guides = [];
  const pull = (axis, low, high) => {
    let best = null;
    for (const line of lines[axis]) for (const edge of [low, (low + high) / 2, high]) if (Math.abs(line - edge) < Math.abs(best?.gap ?? reach)) best = {gap: line - edge, line};
    if (best) guides.push([axis, best.line]);
    return best?.gap || 0;
  };
  const move = [dx + pull('x', box[0], box[2]), dy + pull('y', box[1], box[3])];
  for (const node of view.objects.querySelectorAll('.obj-guide')) node.remove();
  for (const [axis, at] of guides) { const node = el('i', {class: 'obj-guide', 'data-axis': axis}); node.style[axis === 'x' ? 'left' : 'top'] = at + 'px'; view.objects.append(node); }
  return move;
}
const clearGuides = () => { for (const node of reader.querySelectorAll('.obj-guide')) node.remove(); };

reader.addEventListener('pointerdown', event => {
  if (!event.isPrimary || event.button !== 0 || bridge()?.tool) return;
  const pageNode = event.target.closest('.reader-page');
  if (!pageNode) { select(null); return; }
  const view = pages[Number(pageNode.dataset.page) - 1];
  const point = locate(event, view);
  if (!point) return;
  if (editing && editing.node.contains(event.target)) return;
  if (editingLine?.box.contains(event.target)) return;

  const handle = event.target.dataset?.handle;
  if (handle && selected) {
    event.preventDefault();
    finishText();
    drag = {type: handle === 'rotate' ? 'rotate' : 'resize', handle, view, start: point, origin: copyObject(selected), object: selected, id: event.pointerId};
    reader.setPointerCapture(event.pointerId);
    return;
  }
  if (tool === 'select' || tool === 'textedit') {
    const object = objectAt(event.target);
    if (tool === 'textedit' && !object) return;
    if (!object) { if (selected || editing) select(null); return; }
    const already = selected === object;
    if (event.pointerType !== 'touch' || already) event.preventDefault();
    // On touch the first tap selects, so a swipe over an object still scrolls the page.
    drag = {type: MARKS.has(object.kind) || event.pointerType === 'touch' && !already ? 'tap' : 'move', view, start: point, origin: copyObject(object), object, already, id: event.pointerId, moved: false, x: event.clientX, y: event.clientY};
    if (drag.type === 'move') { select(object); reader.setPointerCapture(event.pointerId); }
    return;
  }
  event.preventDefault();
  const {x, y} = point;
  if (tool === 'text') { const at = {view, x, y}; drag = {type: 'click', id: event.pointerId, act: () => { setTool('select'); newText(at.view, at.x, at.y); }}; reader.setPointerCapture(event.pointerId); }
  else if (tool === 'note') {
    setTool('select');
    const note = add({kind: 'note', page: view.index, x: x - 11, y: y - 11, w: 22, h: 22, r: (360 - view.rotation) % 360, text: '', ...styles.note});
    drag = {type: 'click', id: event.pointerId, act: () => openNote(note)};
  } else if (GLYPH_MARKS[tool]) placeMark(tool, view, x, y);
  else if (tool === 'highlight') {
    const caret = caretAt(event);
    drag = {type: 'highlight', view, start: point, id: event.pointerId, caret, object: null, quads: []};
    reader.setPointerCapture(event.pointerId);
  } else if (tool === 'ink' || DRAG_TOOLS.has(tool)) {
    drag = {type: 'draw', view, start: point, points: [[x, y]], id: event.pointerId};
    reader.setPointerCapture(event.pointerId);
    view.objects.append(preview);
    drawPreview(event);
  }
});

function caretAt({clientX, clientY}) {
  const position = document.caretPositionFromPoint?.(clientX, clientY);
  const node = position?.offsetNode, offset = position?.offset;
  const range = node ? null : document.caretRangeFromPoint?.(clientX, clientY);
  const at = node ? [node, offset] : range ? [range.startContainer, range.startOffset] : null;
  return at && at[0].nodeType === 3 && at[0].parentElement?.closest('.textLayer') ? at : null;
}
function rangeQuads(range, view) {
  const rects = [];
  const walker = document.createTreeWalker(view.text, NodeFilter.SHOW_TEXT);
  const part = document.createRange();
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (!range.intersectsNode(node)) continue;
    part.setStart(node, node === range.startContainer ? range.startOffset : 0);
    part.setEnd(node, node === range.endContainer ? range.endOffset : node.length);
    if (part.collapsed) continue;
    for (const rect of part.getClientRects()) rects.push(rectToPage(view, rect));
  }
  if (view.rotation % 180) return mergeRects(rects.map(([x, y, w, h]) => [y, x, h, w])).map(([x, y, w, h]) => [y, x, h, w]);
  return mergeRects(rects);
}

function drawPreview(event) {
  const {view, points} = drag;
  const last = points.at(-1);
  let object;
  if (tool === 'ink') object = inkFrom([points], styles.ink);
  else {
    let [x, y] = last;
    const [sx, sy] = points[0];
    if (event.shiftKey) {
      if (tool === 'rect' || tool === 'ellipse') { const side = Math.max(Math.abs(x - sx), Math.abs(y - sy)); x = sx + side * Math.sign(x - sx || 1); y = sy + side * Math.sign(y - sy || 1); }
      else { const angle = Math.round(Math.atan2(y - sy, x - sx) / (Math.PI / 4)) * Math.PI / 4, length = Math.hypot(x - sx, y - sy); x = sx + length * Math.cos(angle); y = sy + length * Math.sin(angle); }
    }
    object = tool === 'line' || tool === 'arrow' ? lineFrom(tool, [sx, sy], [x, y], styles.shape)
      : {kind: tool, r: 0, ...styles.shape, x: Math.min(x, sx), y: Math.min(y, sy), w: Math.max(1, Math.abs(x - sx)), h: Math.max(1, Math.abs(y - sy))};
  }
  drag.object = {...object, page: view.index};
  placeNode(preview, object);
  preview.replaceChildren(picture(object));
}

reader.addEventListener('pointermove', event => {
  if (!drag || event.pointerId !== drag.id) return;
  if (isPinching()) { cancelDrag(); return; }
  const {object, origin, view} = drag;
  if (drag.type === 'tap') { if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 8) drag = null; return; }
  if (drag.type === 'click') return;
  const point = locate(event, view);
  const dx = point.x - drag.start.x, dy = point.y - drag.start.y;
  if (drag.type === 'move') {
    if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 4) return;
    drag.moved = true;
    if (editing) finishText();
    const [mx, my] = event.altKey ? [dx, dy] : snap(origin, dx, dy);
    Object.assign(object, {x: origin.x + mx, y: origin.y + my});
  } else if (drag.type === 'resize') {
    const change = resize(origin, drag.handle, dx, dy, {keepRatio: ['image', 'ink'].includes(object.kind) ? !event.shiftKey && drag.handle.length === 2 : event.shiftKey, min: 6});
    if (object.kind === 'text') {
      if (drag.handle.length === 2 || drag.handle === 'n' || drag.handle === 's') {
        const factor = Math.max(.2, change.h / origin.h);
        Object.assign(object, {size: Math.max(4, Math.min(200, Math.round(origin.size * factor * 2) / 2)), w: origin.w * factor});
        layoutText(object);
        object.x = drag.handle.includes('w') ? origin.x + origin.w - object.w : origin.x;
        object.y = drag.handle.includes('n') ? origin.y + origin.h - object.h : origin.y;
      } else { Object.assign(object, {auto: false, x: change.x, w: change.w}); layoutText(object); }
    } else Object.assign(object, change);
  } else if (drag.type === 'rotate') {
    const cx = origin.x + origin.w / 2, cy = origin.y + origin.h / 2;
    let angle = origin.r + (Math.atan2(point.y - cy, point.x - cx) - Math.atan2(drag.start.y - cy, drag.start.x - cx)) * 180 / Math.PI;
    const step = event.shiftKey ? 15 : 90, near = Math.round(angle / step) * step;
    if (event.shiftKey || Math.abs(near - angle) < 4) angle = near;
    object.r = ((angle % 360) + 360) % 360;
  } else if (drag.type === 'draw') {
    for (const part of tool === 'ink' ? event.getCoalescedEvents?.() || [event] : [event]) {
      const at = locate(part, view);
      if (tool === 'ink') drag.points.push([at.x, at.y]); else drag.points[1] = [at.x, at.y];
    }
    drawPreview(event);
    return;
  } else if (drag.type === 'highlight') {
    const caret = drag.caret && caretAt(event);
    if (drag.caret) {
      if (!caret) return;
      const range = document.createRange();
      range.setStart(...drag.caret);
      range.setEnd(...caret);
      if (range.collapsed) { range.setStart(...caret); range.setEnd(...drag.caret); }
      drag.quads = rangeQuads(range, view);
    } else drag.quads = [[Math.min(point.x, drag.start.x), Math.min(point.y, drag.start.y), Math.abs(dx), Math.abs(dy)]];
    view.marks.querySelector('.obj-draft')?.remove();
    if (drag.quads.length) { const node = objectNode({kind: 'highlight', id: 0, quads: drag.quads, ...styles.highlight}); node.classList.add('obj-draft'); view.marks.append(node); }
    return;
  }
  drag.changed = true;
  const node = view.objects.querySelector(`.obj[data-id="${object.id}"]`);
  if (node) { if (drag.type === 'move' || drag.type === 'rotate' || object.kind === 'image') placeNode(node, object); else node.replaceWith(objectNode(object)); }
  drawFrame();
});

function cancelDrag() {
  if (!drag) return;
  if (drag.origin && drag.object) { Object.assign(drag.object, drag.origin); redraw(drag.object); }
  preview.remove();
  for (const node of reader.querySelectorAll('.obj-draft')) node.remove();
  clearGuides();
  drag = null;
}
reader.addEventListener('pointercancel', cancelDrag);
reader.addEventListener('pointerup', event => {
  if (!drag || event.pointerId !== drag.id) return;
  const done = drag;
  drag = null;
  clearGuides();
  const {object, view} = done;
  if (done.type === 'click') { done.act(); return; }
  if (done.type === 'draw') {
    preview.remove();
    const first = done.points[0], last = done.points.at(-1);
    if (tool === 'ink') {
      // Strokes drawn in quick succession belong together, like the letters of a word.
      const same = inkRun && inkRun.object.page === view.index && event.timeStamp - inkRun.time < 1200 && objects.includes(inkRun.object) && inkRun.object.color === styles.ink.color && inkRun.object.width === styles.ink.width;
      const strokes = same ? [...inkRun.strokes, done.points] : [done.points];
      const ink = inkFrom(strokes, styles.ink);
      if (same) { Object.assign(inkRun.object, ink); touch(inkRun.object); redraw(inkRun.object); inkRun = {...inkRun, strokes, time: event.timeStamp}; }
      else inkRun = {object: add({...ink, page: view.index}), strokes, time: event.timeStamp};
      return;
    }
    if (Math.hypot(last[0] - first[0], last[1] - first[1]) < 4) {
      const end = [first[0] + 90, first[1] + (tool === 'line' || tool === 'arrow' ? 0 : 60)];
      Object.assign(done.object, tool === 'line' || tool === 'arrow' ? lineFrom(tool, first, end, styles.shape) : {w: 90, h: 60});
    }
    const made = add(done.object);
    setTool('select');
    select(made);
    return;
  }
  if (done.type === 'highlight') {
    view.marks.querySelector('.obj-draft')?.remove();
    const quads = done.quads.filter(quad => quad[2] > 1 && quad[3] > 1);
    if (quads.length) add({kind: 'highlight', page: view.index, quads, ...styles.highlight});
    return;
  }
  if (done.type === 'tap') { select(object); if (object.kind === 'note') openNote(object); return; }
  if (done.changed) {
    if (object.kind === 'pageimage') { void editPageImage(object, object); return; }
    touch(object);
    redraw(object);
    drawFrame();
  } else if (done.type === 'move') {
    if (object.kind === 'note') openNote(object);
    else if (object.kind === 'text' && done.already) editText(object);
  }
});

// ---- Marking selected text ------------------------------------------------

const textBar = el('div', {id: 'text-bar', role: 'toolbar', 'aria-label': 'Selected text', hidden: true});
app.append(textBar);
function selectedQuads() {
  const selection = getSelection();
  if (!selection.rangeCount || selection.isCollapsed) return [];
  const range = selection.getRangeAt(0);
  return pages.filter(view => view.canvas && range.intersectsNode(view.text)).map(view => ({view, quads: rangeQuads(range, view)})).filter(item => item.quads.length);
}
function markSelection(kind) {
  const found = selectedQuads();
  for (const {view, quads} of found) add({kind, page: view.index, quads, ...styles[kind]});
  getSelection().removeAllRanges();
  if (!found.length) status('Select some text on the page first.');
}
function redactSelection() {
  const {regions} = bridge();
  for (const {view, quads} of selectedQuads()) {
    for (const [x, y, w, h] of quads) {
      const box = pageBoxOnScreen(view, x, y, w, h);
      regions.push({index: view.index, box, selected: true, label: 'Selected text'});
    }
  }
  getSelection().removeAllRanges();
  bridge().regionsChanged();
  status('Marked for redaction. Use Export redacted copy under OCR and redaction to remove it for good.');
}
function pageBoxOnScreen(view, x, y, w, h) {
  const corners = [[x, y], [x + w, y + h]].map(([px, py]) => {
    switch (view.rotation) {
      case 90: return [(view.height - py) / view.height, px / view.width];
      case 180: return [(view.width - px) / view.width, (view.height - py) / view.height];
      case 270: return [py / view.height, (view.width - px) / view.width];
      default: return [px / view.width, py / view.height];
    }
  });
  return [Math.min(corners[0][0], corners[1][0]), Math.min(corners[0][1], corners[1][1]), Math.max(corners[0][0], corners[1][0]), Math.max(corners[0][1], corners[1][1])];
}
for (const [name, label, action] of [
  ['highlight', 'Highlight', () => markSelection('highlight')], ['underline', 'Underline', () => markSelection('underline')],
  ['strike', 'Strike', () => markSelection('strike')],
  ['copy', 'Copy', async () => { try { await navigator.clipboard.writeText(getSelection().toString()); status('Copied.'); } catch { document.execCommand('copy'); } getSelection().removeAllRanges(); }],
  ['redact', 'Redact', redactSelection],
]) {
  const button = el('button', {type: 'button', onclick: action}, icon(name, 18), el('span', {text: label}));
  button.addEventListener('pointerdown', event => event.preventDefault());
  textBar.append(button);
}
function placeTextBar() {
  const selection = getSelection();
  const node = selection.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0) : null;
  const inside = node && [node.startContainer, node.endContainer].some(end => (end.nodeType === 1 ? end : end.parentElement)?.closest('#reader .textLayer')) && selection.toString().trim();
  textBar.hidden = !inside || Boolean(drag);
  if (textBar.hidden) return;
  const box = node.getBoundingClientRect(), area = paper.getBoundingClientRect();
  const width = textBar.offsetWidth, height = textBar.offsetHeight;
  // Phones show their own menu above a selection, so sit below it there.
  const below = matchMedia('(pointer: coarse)').matches;
  let top = below ? box.bottom + 18 : box.top - height - 10;
  if (top < area.top + 6) top = box.bottom + 12;
  textBar.style.left = Math.max(8, Math.min(innerWidth - width - 8, box.left + box.width / 2 - width / 2)) + 'px';
  textBar.style.top = Math.max(area.top + 6, Math.min(area.bottom - height - 6, top)) + 'px';
}
let selectionTimer;
document.addEventListener('selectionchange', () => { clearTimeout(selectionTimer); selectionTimer = setTimeout(placeTextBar, 180); });

// ---- Editing the document's own text and images ----------------------------

let linesFor = null; // {data, doc, pages: Map}
let editingLine = null;
async function contentOf(index) {
  const studio = bridge();
  if (linesFor?.data !== studio.data) linesFor = {data: studio.data, doc: studio.engine.open(studio.data), pages: new Map()};
  const cache = linesFor;
  if (!cache.pages.has(index)) {
    cache.pages.set(index, (async () => {
      const doc = await cache.doc;
      const page = doc.getPage(index - 1);
      const content = await readPage(studio.lib, page);
      return {content, lines: groupLines(content.runs), box: pageBox(page)};
    })());
  }
  return cache.pages.get(index);
}
async function drawLines(view) {
  let layer = view.objects.querySelector('.edit-lines');
  let found;
  try { found = await contentOf(view.index); } catch (error) { if (view.index === bridge().page) status(error.message); return; }
  if (tool !== 'textedit' || editingLine?.view === view) return;
  layer = view.objects.querySelector('.edit-lines');
  const [left, bottom, , height] = found.box;
  const next = el('div', {class: 'edit-lines'});
  for (const image of found.content.images) {
    const [x1, y1, x2, y2] = image.box;
    if (x2 - x1 < 6 || y2 - y1 < 6) continue;
    const object = {kind: 'pageimage', id: 0, page: view.index, r: 0, x: x1 - left, y: height - (y2 - bottom), w: x2 - x1, h: y2 - y1, image};
    // A full-page picture is a scan or background: leave it alone.
    if (object.w * object.h > view.width * view.height * .85) continue;
    const node = el('button', {type: 'button', class: 'edit-image', 'aria-label': 'Move or resize image', onclick: () => select(object)});
    placeNode(node, object);
    next.append(node);
  }
  for (const line of found.lines) {
    const node = el('button', {type: 'button', class: 'edit-line', 'aria-label': 'Edit: ' + line.text, onclick: () => void openLine(view, line, found)});
    Object.assign(node.style, {left: line.x - left + 'px', top: height - (line.y - bottom) - line.size * .96 + 'px', width: line.width + 'px', height: line.size * 1.24 + 'px',
      transform: line.angle ? `rotate(${-line.angle}rad)` : '', transformOrigin: `0 ${line.size * .96}px`});
    next.append(node);
  }
  if (layer) layer.replaceWith(next); else view.objects.prepend(next);
  if (!found.lines.length && !found.content.images.length && view.index === bridge().page) {
    status(found.content.nested ? 'The text here is stored as a locked group, so it cannot be edited in place.' : 'No text to edit on this page. If it is a scan, run OCR first or add text on top.');
  }
}

/** The paper colour behind a line, read from the drawn page. */
function backgroundAt(view, node) {
  try {
    const box = node.getBoundingClientRect(), frame = view.canvas.getBoundingClientRect();
    const ratio = view.canvas.width / frame.width;
    const context = view.canvas.getContext('2d');
    const counts = new Map();
    for (const [fx, fy] of [[-.01, .1], [-.01, .9], [1.01, .1], [1.01, .9], [.5, -.05], [.25, -.05], [.75, -.05]]) {
      const x = Math.round((box.left + box.width * fx - 1 - frame.left) * ratio), y = Math.round((box.top + box.height * fy - frame.top) * ratio);
      if (x < 0 || y < 0 || x >= view.canvas.width || y >= view.canvas.height) continue;
      const [r, g, b] = context.getImageData(x, y, 1, 1).data;
      const key = `rgb(${r}, ${g}, ${b})`;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] || '#fff';
  } catch { return '#fff'; }
}

async function openLine(view, line, found) {
  if (editingLine) await editingLine.finish(true);
  finishText();
  select(null);
  const node = [...view.objects.querySelectorAll('.edit-line')][found.lines.indexOf(line)];
  if (!node) return;
  const guess = line.font.style;
  let text = line.text;
  let family = '';
  if (!line.known) {
    // The file does not say which characters these are: use the text the reader recognised, in a standard font.
    const box = node.getBoundingClientRect();
    text = (view.divs || []).filter(div => { const rect = div.getBoundingClientRect(); const y = (rect.top + rect.bottom) / 2; return y > box.top && y < box.bottom && rect.left < box.right - 1 && rect.right > box.left + 1; }).map(div => div.textContent).join(' ').trim();
    family = guess.family;
  }
  const box = el('div', {class: 'edit-box'});
  const input = el('div', {class: 'edit-input', role: 'textbox', 'aria-label': 'Edit text', text});
  const grip = el('i', {class: 'edit-grip', title: 'Drag to move'}, icon('move', 13));
  input.contentEditable = 'plaintext-only';
  if (input.contentEditable !== 'plaintext-only') input.contentEditable = 'true';
  box.append(grip, input);
  box.style.cssText = node.style.cssText;
  Object.assign(box.style, {width: 'auto', minWidth: node.style.width, background: backgroundAt(view, node)});
  const style = {size: line.size, color: line.color, family, bold: guess.bold, italic: guess.italic};
  const session = {view, box, input, style, dx: 0, dy: 0, closed: false};
  session.update = () => {
    Object.assign(input.style, {font: (style.italic ? 'italic ' : '') + (style.bold ? '700 ' : '400 ') + style.size + 'px ' + FAMILIES[style.family || guess.family], lineHeight: '1.24', color: style.color});
    placeBar();
  };
  session.finish = async save => {
    if (session.closed) return;
    session.closed = true;
    editingLine = null;
    const value = input.textContent.replace(/\s*\n\s*/g, ' ').replace(/\u00a0/g, ' ').trimEnd();
    const changed = value !== text || Math.abs(style.size - line.size) > .01 || style.color !== line.color || style.family !== family || session.dx || session.dy ||
      style.family && (style.bold !== guess.bold || style.italic !== guess.italic);
    drawBar();
    if (!save || !changed) { box.remove(); node.hidden = false; return; }
    const {data} = bridge();
    while (bridge().busy) await new Promise(resolve => setTimeout(resolve, 40));
    await bridge().run(async () => {
      const studio = bridge();
      const doc = await studio.engine.open(studio.data);
      const page = doc.getPage(view.index - 1);
      // Saving something else first gives new bytes with the same page content.
      const fresh = studio.data === data ? found.content : await readPage(studio.lib, page);
      const result = await replaceLine(studio.lib, doc, page, fresh, line, {
        text: value, size: style.size, color: style.color, dx: session.dx, dy: -session.dy,
        ...(style.family ? {family: style.family, bold: style.bold, italic: style.italic} : {}),
      }, fontEmbedder(doc));
      await studio.change(await doc.save({updateFieldAppearances: false, objectsPerTick: 400}), {index: view.index});
      studio.status(!value.trim() ? 'Text deleted.' : result.font === 'substitute' && !style.family
        ? 'Text updated. Some letters are not in the document’s font, so a close match was used.' : 'Text updated.');
    });
    box.remove();
    node.hidden = false;
  };
  node.hidden = true;
  view.objects.append(box);
  editingLine = session;
  session.update();
  let grab = null;
  grip.addEventListener('pointerdown', event => { event.preventDefault(); event.stopPropagation(); grip.setPointerCapture(event.pointerId); const at = locate(event, view); grab = {x: at.x - session.dx, y: at.y - session.dy}; });
  grip.addEventListener('pointermove', event => {
    if (!grab) return;
    const at = locate(event, view);
    session.dx = at.x - grab.x;
    session.dy = at.y - grab.y;
    box.style.translate = session.dx + 'px ' + session.dy + 'px';
    placeBar();
  });
  grip.addEventListener('pointerup', () => { grab = null; input.focus({preventScroll: true}); });
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); void session.finish(true); }
    else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); void session.finish(false); }
  });
  input.addEventListener('blur', event => { if (!bar.contains(event.relatedTarget)) setTimeout(() => { if (!session.closed && !grab && document.activeElement !== input && !bar.contains(document.activeElement)) void session.finish(true); }, 120); });
  input.focus({preventScroll: true});
  getSelection().selectAllChildren(input);
  drawBar();
}
async function editPageImage(object, target) {
  await bridge().run(async () => {
    const studio = bridge();
    const doc = await studio.engine.open(studio.data);
    const page = doc.getPage(object.page - 1);
    const [left, bottom, , height] = pageBox(page);
    const content = await readPage(studio.lib, page);
    const image = content.images.find(item => item.start === object.image.start && item.name === object.image.name);
    if (!image) throw Error('The page changed. Try again.');
    replaceImage(studio.lib, doc, page, content, image, target && [target.x + left, bottom + height - target.y - target.h, target.x + target.w + left, bottom + height - target.y]);
    await studio.change(await doc.save({updateFieldAppearances: false, objectsPerTick: 400}), {index: object.page});
    studio.status(target ? 'Image updated.' : 'Image deleted.');
  });
  select(null);
}

// ---- Form fields ----------------------------------------------------------

const pendingForm = new Map(); // field name → {kind, value}
let formTimer;
let formHinted = null;
function formChanged(name, kind, value, size) {
  pendingForm.set(name, {kind, value, size});
  app.toggleAttribute('data-pending', true);
  scheduleForm();
}
function scheduleForm() {
  clearTimeout(formTimer);
  formTimer = setTimeout(() => {
    // Wait until typing moves out of the form so fields keep focus while tabbing through them.
    if (!pendingForm.size) return;
    if (document.activeElement?.closest?.('.page-forms') && isTyping(document.activeElement) || bridge().busy) { scheduleForm(); return; }
    void bridge().run(async () => {});
  }, 700);
}
async function commitForm() {
  if (!pendingForm.size) return;
  const work = new Map(pendingForm);
  const studio = bridge();
  const {lib} = studio;
  const doc = await studio.engine.open(studio.data);
  const form = pdfForm(lib, doc);
  const embed = fontEmbedder(doc);
  pendingForm.clear();
  const failed = [];
  for (const [name, {kind, value, size}] of work) {
    const field = form.getFieldMaybe(name);
    if (!field || field.isReadOnly()) continue;
    try {
      // A radio button is known by its label or, in other files, only by its internal state name.
      if (kind === 'radio' && !field.getOptions().includes(value)) field.acroField.setValue(lib.PDFName.of(value));
      else {
        setField(lib, field, value);
        if (kind === 'text') {
          if (size) try { field.setFontSize(size); } catch { /* the field has no text style of its own */ }
          if (value) field.updateAppearances(await embed(value.replace(/\n/g, ' '), {}));
        }
      }
    } catch (error) { failed.push(name + ': ' + error.message); }
  }
  await changeQuietly(await doc.save({objectsPerTick: 400}));
  if (failed.length) studio.status('Not saved: ' + failed.join(' '));
}
function drawForm(view) {
  const active = view.forms.contains(document.activeElement) ? document.activeElement : null;
  const focus = active && {name: active.dataset.field, start: active.selectionStart, end: active.selectionEnd};
  const nodes = [];
  for (const item of view.annotations) {
    if (item.subtype !== 'Widget' || !item.fieldName || item.hidden || !item.rect) continue;
    const [left, bottom] = view.viewport.rawDims ? [view.viewport.rawDims.pageX, view.viewport.rawDims.pageY] : [0, 0];
    const [x1, y1, x2, y2] = item.rect;
    const box = {x: x1 - left, y: view.height - (y2 - bottom), w: x2 - x1, h: y2 - y1, r: 0};
    const name = item.fieldName;
    const pending = pendingForm.get(name);
    let node;
    if (item.fieldType === 'Sig') {
      if (item.fieldValue || item.hasOwnValue) continue;
      node = el('button', {type: 'button', class: 'field field-sign', onclick: () => void sign([box.x, box.y, box.w, box.h], {view, x: box.x, y: box.y})}, 'Sign here');
    } else if (item.readOnly) continue;
    else if (item.checkBox || item.radioButton) {
      const on = pending ? pending.value === true || pending.value === item.buttonValue : item.checkBox ? item.fieldValue === item.exportValue && item.fieldValue !== 'Off' : item.fieldValue === item.buttonValue;
      node = el('button', {type: 'button', role: item.checkBox ? 'checkbox' : 'radio', class: 'field field-check', 'aria-checked': String(on), 'aria-label': item.alternativeText || name, 'data-pending': Boolean(pending)});
      node.onclick = () => {
        const checked = node.getAttribute('aria-checked') === 'true';
        if (item.radioButton && checked) return;
        for (const other of reader.querySelectorAll('.field-check')) if (other.dataset.field === name) { other.setAttribute('aria-checked', 'false'); other.dataset.pending = ''; }
        node.setAttribute('aria-checked', String(!checked));
        node.dataset.pending = '';
        formChanged(name, item.checkBox ? 'checkbox' : 'radio', item.checkBox ? !checked : item.buttonValue);
      };
    } else if (item.fieldType === 'Ch') {
      const values = [].concat(pending ? pending.value : item.fieldValue ?? []);
      node = el('select', {class: 'field', 'aria-label': item.alternativeText || name, multiple: item.multiSelect}, item.multiSelect ? null : el('option', {value: '', text: ''}),
        ...(item.options || []).map(option => el('option', {value: option.displayValue, text: option.displayValue, selected: values.includes(option.displayValue) || values.includes(option.exportValue)})));
      node.onchange = () => { node.dataset.pending = ''; formChanged(name, 'choice', [...node.selectedOptions].map(option => option.value).filter(Boolean)); };
    } else if (item.fieldType === 'Tx') {
      node = el(item.multiLine ? 'textarea' : 'input', {class: 'field', 'aria-label': item.alternativeText || name, maxlength: item.maxLen || null, type: item.multiLine ? null : 'text', autocomplete: 'off', spellcheck: 'false'});
      node.value = pending ? pending.value : item.fieldValue || '';
      const own = item.defaultAppearanceData?.fontSize || 0;
      const most = Math.max(6, box.h * (item.multiLine ? .4 : .75));
      const size = own && own <= most ? own : Math.round(Math.min(12, most) * 10) / 10;
      node.style.fontSize = size + 'px';
      node.style.textAlign = ['left', 'center', 'right'][item.textAlignment] || 'left';
      node.oninput = () => { node.dataset.pending = ''; formChanged(name, 'text', node.value, size === own ? 0 : size); };
    } else continue;
    node.dataset.field = name;
    if (pending) node.dataset.pending = '';
    if (item.required) node.dataset.required = '';
    placeNode(node, box);
    nodes.push(node);
  }
  view.forms.replaceChildren(...nodes);
  if (focus) {
    const again = nodes.find(node => node.dataset.field === focus.name);
    again?.focus({preventScroll: true});
    if (again?.setSelectionRange && focus.start != null) try { again.setSelectionRange(focus.start, focus.end); } catch { /* not a text field */ }
  }
  if (nodes.length && formHinted !== bridge().documentId) {
    formHinted = bridge().documentId;
    setTimeout(() => status('This PDF has form fields. ' + (matchMedia('(pointer: coarse)').matches ? 'Tap' : 'Click') + ' a field to fill it in.'), 900);
  }
}

// ---- Keyboard and clipboard -----------------------------------------------

let clipboard = null;
window.addEventListener('keydown', event => {
  if (document.querySelector('dialog[open]') || app.hasAttribute('data-home') || !bridge()?.ready) return;
  if (event.key === 'Escape') {
    if (editing) { finishText(); return; }
    if (selected) { select(null); return; }
    if (tool !== 'select') setTool('select');
    return;
  }
  if (isTyping(event.target) || event.altKey) return;
  const command = event.metaKey || event.ctrlKey;
  if (selected && !editing) {
    const nudge = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]}[event.key];
    if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); deleteSelected(); return; }
    if (event.key === 'Enter' && selected.kind === 'text') { event.preventDefault(); editText(selected); return; }
    if (nudge && !MARKS.has(selected.kind) && selected.kind !== 'pageimage') {
      event.preventDefault();
      selected.x += nudge[0] * (event.shiftKey ? 10 : 1);
      selected.y += nudge[1] * (event.shiftKey ? 10 : 1);
      touch(selected); redraw(selected); drawFrame();
      return;
    }
    if (command && event.key.toLowerCase() === 'd') { event.preventDefault(); duplicate(); return; }
    if (command && ['c', 'x'].includes(event.key.toLowerCase()) && !MARKS.has(selected.kind) && selected.kind !== 'pageimage' && getSelection().isCollapsed) {
      clipboard = copyObject(selected);
      delete clipboard.ref;
      if (event.key.toLowerCase() === 'x') deleteSelected(); else status('Copied.');
      event.preventDefault();
      navigator.clipboard?.writeText(selected?.text || '').catch(() => {});
    }
  }
});
window.addEventListener('paste', event => {
  if (isTyping(event.target) || !bridge()?.ready || app.hasAttribute('data-home') || document.querySelector('dialog[open]')) return;
  const image = [...event.clipboardData.files].find(file => /^image\//.test(file.type));
  if (image) { event.preventDefault(); void insertImage(image); return; }
  const text = event.clipboardData.getData('text/plain').trim();
  if (clipboard && (!text || text === clipboard.text)) {
    const spot = visibleSpot();
    const copy = {...clipboard, page: spot.view.index};
    if (copy.page === clipboard.page) { copy.x += 12; copy.y += 12; }
    clipboard = {...copy};
    select(add(copy));
  } else if (text) {
    const spot = visibleSpot();
    const object = {kind: 'text', page: spot.view.index, x: spot.x - 130, y: spot.y - 20, w: 260, h: 0, r: (360 - spot.view.rotation) % 360, ...styles.text, text: text.slice(0, 5000), auto: text.length < 40 && !text.includes('\n')};
    layoutText(object);
    select(add(object));
  }
});

reader.dataset.tool = tool;
void document.fonts?.load("14px 'PSP Sans'");
void document.fonts?.load("700 14px 'PSP Sans'");
globalThis.PDFStudioEditor = {setTool, getTool, sign, addImage, savePending, hasPending, get objects() { return objects; }, makeCurrent};

// ---- Toolbar --------------------------------------------------------------

const toolButton = (name, glyph, label, action) => el('button', {type: 'button', 'data-edit-tool': name, 'aria-pressed': 'false', title: label, onclick: action || (() => setTool(tool === name ? 'select' : name))}, icon(glyph, 20), el('span', {text: label}));
const menu = el('div', {class: 'tool-menu', role: 'menu', hidden: true});
function openMenu(button, entries) {
  const same = !menu.hidden && menu.dataset.for === button.dataset.editTool;
  menu.hidden = same;
  button.setAttribute('aria-expanded', String(!same));
  if (same) return;
  menu.dataset.for = button.dataset.editTool;
  menu.replaceChildren(...entries.map(([name, label]) => el('button', {type: 'button', role: 'menuitem', onclick: () => { closeMenu(); setTool(name); }}, icon(name, 20), el('span', {text: label}))));
  const box = button.getBoundingClientRect();
  menu.style.left = Math.max(8, Math.min(innerWidth - menu.offsetWidth - 8, box.left)) + 'px';
  menu.style.top = (box.bottom + menu.offsetHeight + 8 > innerHeight ? box.top - menu.offsetHeight - 6 : box.bottom + 6) + 'px';
  menu.firstChild.focus();
}
function closeMenu() {
  if (menu.hidden) return;
  menu.hidden = true;
  toolbar.querySelector('[aria-expanded="true"]')?.setAttribute('aria-expanded', 'false');
}
document.addEventListener('pointerdown', event => { if (!menu.contains(event.target) && !event.target.closest?.('[aria-haspopup]')) closeMenu(); }, true);
menu.addEventListener('keydown', event => {
  if (event.key === 'Escape') { event.stopPropagation(); const from = toolbar.querySelector('[aria-expanded="true"]'); closeMenu(); from?.focus(); }
  const step = {ArrowDown: 1, ArrowUp: -1}[event.key];
  if (step) { event.preventDefault(); const list = [...menu.children]; list[(list.indexOf(document.activeElement) + step + list.length) % list.length].focus(); }
});
const menuButton = (name, glyph, label, entries) => {
  const button = toolButton(name, glyph, label, () => openMenu(button, entries));
  button.setAttribute('aria-haspopup', 'menu');
  button.setAttribute('aria-expanded', 'false');
  return button;
};
const toolbar = el('div', {id: 'edit-tools', role: 'toolbar', 'aria-label': 'Edit this page', hidden: true},
  toolButton('select', 'select', 'Select', () => setTool('select')), toolButton('textedit', 'textedit', 'Edit text'), toolButton('text', 'text', 'Add text'),
  toolButton('sign', 'sign', 'Sign', () => void sign()), toolButton('highlight', 'highlight', 'Highlight'), toolButton('ink', 'pen', 'Draw'),
  menuButton('shapes', 'shapes', 'Shapes', [['rect', 'Rectangle'], ['ellipse', 'Ellipse'], ['line', 'Line'], ['arrow', 'Arrow']]),
  menuButton('marks', 'check', 'Marks', [['check', 'Tick'], ['cross', 'Cross'], ['dot', 'Dot']]),
  toolButton('image', 'image', 'Image', () => addImage()), toolButton('note', 'note', 'Note'));
toolbar.firstChild.setAttribute('aria-pressed', 'true');
paper.before(toolbar);
app.append(menu);
app.addEventListener('pdf-document', () => { toolbar.hidden = false; });

// Highlights lie under the text layer, so a plain click looks for one at that spot.
reader.addEventListener('click', event => {
  if (tool !== 'select' || selected || bridge()?.tool || !getSelection().isCollapsed || event.target.closest('.obj, .field, a, .obj-frame')) return;
  const point = locate(event);
  if (!point) return;
  const mark = objects.findLast(object => object.page === point.view.index && MARKS.has(object.kind) && object.quads.some(([x, y, w, h]) => point.x >= x && point.x <= x + w && point.y >= y && point.y <= y + h));
  if (mark) select(mark);
});
