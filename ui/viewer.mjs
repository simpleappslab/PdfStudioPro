// PDF Studio Pro: the continuous page view. It draws every page of the open document at screen
// sharpness, with selectable text, links and search highlights, and gives the editor its layers.
import {el, bridge, icon} from './dom.mjs';
import {POINT, zoomScale, nextZoom, renderScale, currentPage, indexText, findMatches, mergeRects} from './viewer-core.mjs';
import {layerTransform, toPageSpace} from './annot-core.mjs';

const $ = id => document.getElementById(id);
const app = $('pdf-app');
const paper = $('paper');
const markup = $('markup');
const reader = el('div', {id: 'reader', hidden: true});
$('page-surface').before(reader);
const compact = matchMedia('(max-width: 900px)');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

export const pages = [];
/** beforeRender(view) may await; rendered(view) runs once a page's canvas and text are up to date. */
export const hooks = {beforeRender: async () => {}, rendered: () => {}, layout: () => {}, document: () => {}};
let documentId = -1;
let generation = 0;
let zoomChoice = 'auto';
let scale = POINT;
let pinned = 0;

// ---- Content identity: a save of on-page objects does not change what the canvas shows -------

const contentKeys = new WeakMap();
const keyOf = data => {
  if (!contentKeys.has(data)) contentKeys.set(data, Symbol('content'));
  return contentKeys.get(data);
};
/** Says that `next` draws the same page canvases as `previous`. */
export const sameContent = (previous, next) => contentKeys.set(next, keyOf(previous));

// ---- Pages ----------------------------------------------------------------

function makePage(index) {
  const view = {
    index, node: el('section', {class: 'reader-page', 'data-page': index, 'aria-label': 'Page ' + index}),
    canvas: null, text: el('div', {class: 'textLayer'}), marks: el('div', {class: 'page-layer page-marks'}),
    finds: el('div', {class: 'page-finds', 'aria-hidden': 'true'}), links: el('div', {class: 'page-links'}),
    forms: el('div', {class: 'page-layer page-forms'}), objects: el('div', {class: 'page-layer page-objects'}),
    regions: el('div', {class: 'page-regions', 'aria-hidden': 'true'}),
    pdfPage: null, viewport: null, width: 0, height: 0, rotation: 0, drawnKey: null, drawnScale: 0, textKey: null, content: null, annotations: [],
  };
  view.node.append(view.marks, view.text, view.finds, view.links, view.forms, view.regions, view.objects);
  return view;
}

function applySize(view, pdfPage) {
  const base = pdfPage.getViewport({scale: 1, rotation: 0});
  const shown = pdfPage.getViewport({scale: 1});
  if (view.width === base.width && view.height === base.height && view.rotation === shown.rotation) { view.viewport = shown; return; }
  Object.assign(view, {width: base.width, height: base.height, rotation: shown.rotation, viewport: shown});
  view.node.style.setProperty('--w', shown.width);
  view.node.style.setProperty('--h', shown.height);
  const [a, b, c, d, e, f] = layerTransform(view.rotation, view.width, view.height);
  for (const layer of [view.marks, view.forms, view.objects]) {
    layer.style.width = view.width + 'px';
    layer.style.height = view.height + 'px';
    layer.style.transform = `scale(var(--zoom)) matrix(${a},${b},${c},${d},${e},${f})`;
  }
}

async function pageOf(view) {
  if (view.pdfPage) return view.pdfPage;
  const token = generation;
  const pdfPage = await bridge().viewer.getPage(view.index);
  if (token !== generation) throw new DOMException('Superseded', 'AbortError');
  view.pdfPage = pdfPage;
  applySize(view, pdfPage);
  return pdfPage;
}

async function measure(token) {
  // The first pages set the layout; the rest are corrected in small batches without moving the reader.
  for (let from = 0; from < pages.length; from += 40) {
    const batch = await Promise.all(pages.slice(from, from + 40).map(view => bridge().viewer.getPage(view.index).catch(() => null)));
    if (token !== generation) return;
    keepPlace(() => batch.forEach((pdfPage, offset) => { if (pdfPage) { pages[from + offset].pdfPage ??= pdfPage; applySize(pages[from + offset], pdfPage); } }));
    if (from === 0) refreshScale();
  }
}

/** Runs a layout change and keeps the point being read under the same spot on screen. */
function keepPlace(change, clientX, clientY) {
  const box = paper.getBoundingClientRect();
  const x = clientX ?? box.left + box.width / 2, y = clientY ?? box.top + Math.min(box.height * .38, 300);
  const anchor = pages[visibleIndex()];
  if (!anchor || reader.hidden) return change();
  const before = anchor.node.getBoundingClientRect();
  const fx = (x - before.left) / (before.width || 1), fy = (y - before.top) / (before.height || 1);
  change();
  const after = anchor.node.getBoundingClientRect();
  paper.scrollLeft += after.left + after.width * fx - x;
  paper.scrollTop += after.top + after.height * fy - y;
}

// ---- Drawing --------------------------------------------------------------

const near = new Set();
const observer = new IntersectionObserver(entries => {
  for (const {target, isIntersecting} of entries) {
    const view = pages[Number(target.dataset.page) - 1];
    if (!view || view.node !== target) continue;
    if (isIntersecting) near.add(view); else near.delete(view);
  }
  pump();
}, {root: paper, rootMargin: '900px 0px'});

let drawing = null;
let drawAgain = false;
const centre = view => { const box = view.node.getBoundingClientRect(), frame = paper.getBoundingClientRect(); return Math.abs((box.top + box.bottom) / 2 - (frame.top + frame.bottom) / 2); };

function pump() {
  drawAgain = true;
  drawing ??= (async () => {
    while (drawAgain) {
      drawAgain = false;
      const studio = bridge();
      if (!studio?.ready || !pages.length) break;
      const key = keyOf(studio.data);
      const ratio = Math.min(devicePixelRatio || 1, 3);
      const due = [...near].filter(view => view.drawnKey !== key || Math.abs(view.drawnScale - renderScale(scale, ratio, view.viewport || {width: 612, height: 792})) > .001)
        .sort((a, b) => centre(a) - centre(b))[0];
      if (!due) break;
      drawAgain = true;
      try { await draw(due, key, ratio); } catch (error) {
        if (error?.name !== 'AbortError' && !/cancel|destroy|worker/i.test(error?.message || '')) {
          due.drawnKey = key;
          due.drawnScale = renderScale(scale, ratio, due.viewport || {width: 612, height: 792});
          due.node.dataset.failed = '';
          console.warn('Page ' + due.index + ' could not be drawn.', error);
        } else await new Promise(resolve => setTimeout(resolve, 30));
      }
    }
    for (const view of pages) {
      if (view.canvas && !near.has(view)) {
        view.canvas.width = view.canvas.height = 0;
        view.canvas.remove();
        view.canvas = null;
        view.drawnKey = view.textKey = null;
        view.text.replaceChildren();
      }
    }
  })().finally(() => { drawing = null; if (drawAgain) pump(); });
}

async function draw(view, key, ratio) {
  const token = generation;
  const pdfPage = await pageOf(view);
  const target = renderScale(scale, ratio, view.viewport);
  view.annotations = await pdfPage.getAnnotations();
  await hooks.beforeRender(view);
  if (token !== generation) return;
  const viewport = pdfPage.getViewport({scale: target});
  const canvas = el('canvas', {class: 'page-canvas', role: 'img', 'aria-label': 'Page ' + view.index});
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  const task = pdfPage.render({canvas, viewport, annotationMode: bridge().pdfjs.AnnotationMode.ENABLE_STORAGE});
  await task.promise;
  if (token !== generation) return;
  if (view.canvas) { view.canvas.replaceWith(canvas); view.canvas.width = view.canvas.height = 0; } else view.node.prepend(canvas);
  view.canvas = canvas;
  view.drawnKey = key;
  view.drawnScale = target;
  delete view.node.dataset.failed;
  if (view.textKey !== key) {
    view.textKey = key;
    await drawText(view, pdfPage, token);
    await drawLinks(view);
  }
  hooks.rendered(view);
}

async function drawText(view, pdfPage, token) {
  view.content = await pdfPage.getTextContent();
  if (token !== generation) return;
  const container = el('div', {class: 'textLayer'});
  const layer = new (bridge().pdfjs.TextLayer)({textContentSource: view.content, container, viewport: view.viewport});
  await layer.render();
  if (token !== generation) return;
  // A selection in progress survives when the text did not change.
  if (view.text.childElementCount && view.text.textContent === container.textContent && view.text.dataset.mainRotation === container.dataset.mainRotation) return;
  view.divs = layer.textDivs;
  view.text.replaceWith(container);
  view.text = container;
  drawFinds(view);
}

// Browsers select everything up to the end of a page when a drag crosses blank space, because the text
// spans are positioned one by one. With a mouse, this app picks the nearest text itself instead.
function caretNear(x, y) {
  let best = null, least = Infinity;
  for (const view of pages) {
    if (!view.canvas) continue;
    const box = view.node.getBoundingClientRect();
    const outside = Math.max(box.top - y, 0, y - box.bottom);
    if (outside >= least) continue;
    for (const span of view.divs || []) {
      if (!span.isConnected || !span.firstChild?.length) continue;
      const rect = span.getBoundingClientRect();
      const dx = Math.max(rect.left - x, 0, x - rect.right), dy = Math.max(rect.top - y, 0, y - rect.bottom);
      // Being on the same line matters more than being close to its end.
      const distance = view.rotation % 180 ? dx * 6 + dy : dx + dy * 6;
      if (distance < least) { least = distance; best = {node: span.firstChild, rect}; if (!distance) break; }
    }
    if (!least) break;
  }
  if (!best) return null;
  const {node, rect} = best;
  const cx = Math.min(Math.max(x, rect.left + .5), rect.right - .5), cy = Math.min(Math.max(y, rect.top + 1), rect.bottom - 1);
  const place = document.caretPositionFromPoint?.(cx, cy);
  const range = place ? null : document.caretRangeFromPoint?.(cx, cy);
  if (place?.offsetNode === node) return [node, place.offset];
  if (range?.startContainer === node) return [node, range.startOffset];
  return [node, x > (rect.left + rect.right) / 2 ? node.length : 0];
}
let textDrag = null;
reader.addEventListener('mousedown', event => {
  // Double and triple clicks keep the browser's word and line selection.
  if (event.button !== 0 || event.detail > 1 || reader.dataset.tool !== 'select' || !event.target.closest?.('.textLayer')) return;
  const from = caretNear(event.clientX, event.clientY);
  if (!from) return;
  event.preventDefault();
  if (document.activeElement !== document.body) document.activeElement.blur?.();
  const selection = getSelection();
  if (event.shiftKey && selection.anchorNode?.parentElement?.closest('.textLayer')) selection.extend(...from);
  else selection.removeAllRanges();
  textDrag = {from: event.shiftKey && selection.anchorNode ? [selection.anchorNode, selection.anchorOffset] : from, x: event.clientX, y: event.clientY, moved: false};
});
function extendText() {
  const to = textDrag.moved && textDrag.from[0].isConnected && caretNear(textDrag.x, textDrag.y);
  if (to) getSelection().setBaseAndExtent(...textDrag.from, ...to);
}
window.addEventListener('mousemove', event => {
  if (!textDrag) return;
  if (!(event.buttons & 1)) { textDrag = null; return; }
  if (!textDrag.moved && Math.hypot(event.clientX - textDrag.x, event.clientY - textDrag.y) < 3) return;
  Object.assign(textDrag, {x: event.clientX, y: event.clientY, moved: true});
  extendText();
  const box = paper.getBoundingClientRect();
  const push = event.clientY > box.bottom - 24 ? 1 : event.clientY < box.top + 24 ? -1 : 0;
  if (push && !textDrag.timer) textDrag.timer = setInterval(() => { if (!textDrag) return; paper.scrollBy(0, textDrag.push * 14); extendText(); }, 30);
  textDrag.push = push;
  if (!push) { clearInterval(textDrag.timer); textDrag.timer = 0; }
});
window.addEventListener('mouseup', () => { clearInterval(textDrag?.timer); textDrag = null; });

async function drawLinks(view) {
  const nodes = [];
  for (const item of view.annotations) {
    if (item.subtype !== 'Link' || !item.rect) continue;
    const safe = item.url && /^(?:https?|mailto|tel):/i.test(item.url);
    if (!safe && !item.dest) continue;
    const [x1, y1] = view.viewport.convertToViewportPoint(item.rect[0], item.rect[1]);
    const [x2, y2] = view.viewport.convertToViewportPoint(item.rect[2], item.rect[3]);
    const link = safe ? el('a', {href: item.url, target: '_blank', rel: 'noopener noreferrer', title: item.url})
      : el('a', {href: '#page', title: 'Go to linked page', onclick: event => { event.preventDefault(); void followLink(item.dest); }});
    link.setAttribute('aria-label', link.title);
    placeBox(link, Math.min(x1, x2), Math.min(y1, y2), Math.abs(x1 - x2), Math.abs(y1 - y2));
    nodes.push(link);
  }
  view.links.replaceChildren(...nodes);
}
function placeBox(node, x, y, w, h) {
  for (const [name, value] of Object.entries({left: x, top: y, width: w, height: h})) node.style[name] = `calc(${value.toFixed(2)}px * var(--zoom))`;
}
async function followLink(dest) {
  const pdf = bridge().viewer;
  try {
    const target = typeof dest === 'string' ? await pdf.getDestination(dest) : dest;
    const index = Number.isInteger(target?.[0]) ? target[0] + 1 : 1 + await pdf.getPageIndex(target[0]);
    bridge().go(index);
  } catch { bridge().status('This link does not lead to a page in the document.'); }
}

// ---- Zoom -----------------------------------------------------------------

const zoomSelect = $('zoom');
const custom = el('option', {value: 'custom', hidden: true});
zoomSelect.append(custom);

function refreshScale(anchorX, anchorY) {
  const first = pages[(bridge()?.page || 1) - 1] || pages[0];
  if (!first?.viewport) return;
  const gutter = compact.matches ? 16 : 48;
  const next = zoomScale(zoomChoice, first.viewport, {width: paper.clientWidth - gutter, height: paper.clientHeight - gutter});
  if (Math.abs(next - scale) < 1e-4 && reader.style.getPropertyValue('--zoom')) return;
  keepPlace(() => { scale = next; reader.style.setProperty('--zoom', scale); }, anchorX, anchorY);
  hooks.layout();
  syncMarkup();
  schedulePump();
}
let pumpTimer;
const schedulePump = () => { clearTimeout(pumpTimer); pumpTimer = setTimeout(pump, 120); };

export function setZoom(choice, x, y) {
  zoomChoice = choice;
  const known = [...zoomSelect.options].find(option => option !== custom && option.value !== '' && (option.value === String(choice) || Number(option.value) === Number(choice)));
  custom.hidden = Boolean(known);
  if (!known) { custom.value = String(choice); custom.textContent = Math.round(Number(choice) * 100) + '%'; }
  zoomSelect.value = known ? known.value : custom.value;
  refreshScale(x, y);
}
export const stepZoom = (direction, x, y) => setZoom(nextZoom(scale / POINT, direction), x, y);
export const getScale = () => scale;
zoomSelect.onchange = () => setZoom(zoomSelect.value);
zoomSelect.value = 'auto';
zoomSelect.before(el('button', {type: 'button', id: 'zoom-out', 'aria-label': 'Zoom out', title: 'Zoom out (Ctrl −)', onclick: () => stepZoom(-1)}, icon('minus', 17)));
zoomSelect.after(el('button', {type: 'button', id: 'zoom-in', 'aria-label': 'Zoom in', title: 'Zoom in (Ctrl +)', onclick: () => stepZoom(1)}, icon('plus', 17)));
new ResizeObserver(() => { if (['auto', 'fit', 'page'].includes(zoomChoice)) refreshScale(); schedulePump(); }).observe(paper);

paper.addEventListener('wheel', event => {
  pinned = 0;
  if (!event.ctrlKey && !event.metaKey || reader.hidden) return;
  event.preventDefault();
  const next = Math.min(5, Math.max(.2, scale / POINT * Math.exp(-Math.max(-60, Math.min(60, event.deltaY)) / 220)));
  setZoom(Number(next.toFixed(3)), event.clientX, event.clientY);
}, {passive: false});

let pinch = null;
const spread = touches => Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
paper.addEventListener('touchstart', event => {
  pinned = 0;
  if (event.touches.length === 2 && !reader.hidden) pinch = {distance: spread(event.touches), zoom: scale / POINT, x: (event.touches[0].clientX + event.touches[1].clientX) / 2, y: (event.touches[0].clientY + event.touches[1].clientY) / 2};
}, {passive: true});
paper.addEventListener('touchmove', event => {
  if (!pinch || event.touches.length !== 2) return;
  event.preventDefault();
  const [a, b] = event.touches;
  const x = (a.clientX + b.clientX) / 2, y = (a.clientY + b.clientY) / 2;
  paper.scrollBy(pinch.x - x, pinch.y - y);
  Object.assign(pinch, {x, y});
  setZoom(Number(Math.min(5, Math.max(.2, pinch.zoom * spread(event.touches) / pinch.distance)).toFixed(3)), x, y);
}, {passive: false});
for (const type of ['touchend', 'touchcancel']) paper.addEventListener(type, event => { if (event.touches.length < 2) pinch = null; });
for (const type of ['gesturestart', 'gesturechange']) paper.addEventListener(type, event => event.preventDefault());
export const isPinching = () => Boolean(pinch);

// Double tap zooms in on that spot, and back out again.
let lastTap = null;
let tapStart = null;
paper.addEventListener('touchstart', event => {
  const [touch] = event.touches;
  tapStart = event.touches.length === 1 ? {x: touch.clientX, y: touch.clientY, time: event.timeStamp} : null;
}, {passive: true});
paper.addEventListener('touchend', event => {
  const [touch] = event.changedTouches;
  const tap = tapStart && event.timeStamp - tapStart.time < 250 && Math.hypot(touch.clientX - tapStart.x, touch.clientY - tapStart.y) < 10
    && reader.dataset.tool === 'select' && !bridge()?.tool && event.target.closest?.('.reader-page') && !event.target.closest('.obj, .obj-frame, a, input, select, textarea, button, [contenteditable]');
  tapStart = null;
  if (!tap) { lastTap = null; return; }
  if (lastTap && event.timeStamp - lastTap.time < 320 && Math.hypot(touch.clientX - lastTap.x, touch.clientY - lastTap.y) < 30) {
    lastTap = null;
    event.preventDefault();
    getSelection()?.removeAllRanges();
    if (['auto', 'fit', 'page'].includes(zoomChoice)) setZoom(Number(Math.min(5, scale / POINT * 2.2).toFixed(3)), touch.clientX, touch.clientY);
    else setZoom(compact.matches ? 'fit' : 'auto', touch.clientX, touch.clientY);
  } else lastTap = {x: touch.clientX, y: touch.clientY, time: event.timeStamp};
}, {passive: false});

// ---- Current page and the engine's drawing canvas -------------------------

function visibleIndex() {
  if (!pages.length) return 0;
  const base = reader.offsetTop;
  return currentPage(pages.map(view => base + view.node.offsetTop), pages.map(view => base + view.node.offsetTop + view.node.offsetHeight), paper.scrollTop, paper.clientHeight);
}

/** Tells the engine which page is current and lays its drawing canvas over that page. */
export function makeCurrent(index, pin = false) {
  const view = pages[index - 1];
  if (!view?.viewport) return;
  if (pin) pinned = index;
  if (markup.parentElement !== view.node) view.node.append(markup);
  const target = renderScale(scale, Math.min(devicePixelRatio || 1, 2), view.viewport, 8_000_000);
  bridge().sync(index, view.pdfPage.getViewport({scale: target}));
}
function syncMarkup() {
  const studio = bridge();
  if (studio?.ready && !studio.busy && pages[studio.page - 1]?.pdfPage) makeCurrent(studio.page);
}
let scrollFrame = 0;
paper.addEventListener('scroll', () => {
  scrollFrame ||= requestAnimationFrame(() => {
    scrollFrame = 0;
    const studio = bridge();
    if (pinned || !studio?.ready || studio.busy || reader.hidden) return;
    const index = visibleIndex() + 1;
    if (index === studio.page) return;
    if (pages[index - 1]?.pdfPage) makeCurrent(index);
    else pageOf(pages[index - 1]).then(() => { if (!pinned && !studio.busy && visibleIndex() + 1 === index) makeCurrent(index); }).catch(() => {});
  });
}, {passive: true});
paper.addEventListener('keydown', () => { pinned = 0; });
paper.addEventListener('pointerdown', event => {
  const node = event.target.closest?.('.reader-page');
  if (!node) { pinned = 0; return; }
  const index = Number(node.dataset.page);
  const studio = bridge();
  if (studio.busy) return;
  if (index !== studio.page) {
    makeCurrent(index, true);
    // The engine's own drawing tools listen on one canvas: hand this press to it on the new page.
    if (studio.tool && event.target !== markup) {
      event.stopPropagation();
      markup.dispatchEvent(new PointerEvent('pointerdown', event));
    }
  } else pinned = index;
}, true);

export function scrollToPage(index, smooth = false) {
  const view = pages[index - 1];
  if (!view) return;
  pinned = index;
  const top = reader.offsetTop + view.node.offsetTop - 12;
  // A long glide past many pages is slow and swallows the reader's own scrolling, so only short hops glide.
  const near = Math.abs(top - paper.scrollTop) < paper.clientHeight * 2.5;
  paper.scrollTo({top, behavior: smooth && near && !reduced.matches ? 'smooth' : 'instant'});
}
const isShown = view => {
  const box = view.node.getBoundingClientRect(), frame = paper.getBoundingClientRect();
  return box.bottom > frame.top + 40 && box.top < frame.bottom - 40;
};

/** Page view and page-space point under a pointer event. */
export function locate(event, view = null) {
  const target = view || pages[Number(document.elementFromPoint(event.clientX, event.clientY)?.closest('.reader-page')?.dataset.page) - 1];
  if (!target?.viewport) return null;
  const box = target.node.getBoundingClientRect();
  const [x, y] = toPageSpace(target.rotation, target.width, target.height, (event.clientX - box.left) / scale, (event.clientY - box.top) / scale);
  return {view: target, x, y};
}
/** A client rectangle as [x, y, w, h] in a page's space. */
export function rectToPage(view, rect) {
  const box = view.node.getBoundingClientRect();
  const a = toPageSpace(view.rotation, view.width, view.height, (rect.left - box.left) / scale, (rect.top - box.top) / scale);
  const b = toPageSpace(view.rotation, view.width, view.height, (rect.right - box.left) / scale, (rect.bottom - box.top) / scale);
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])];
}

// ---- Document changes -----------------------------------------------------

app.addEventListener('pdf-document', ({detail}) => {
  const studio = bridge();
  const fresh = detail.documentId !== documentId;
  documentId = detail.documentId;
  const token = ++generation;
  reader.hidden = false;
  if (fresh || pages.length !== studio.viewer.numPages) {
    observer.disconnect();
    near.clear();
    const count = studio.viewer.numPages;
    const old = pages.splice(0);
    markup.remove();
    const guess = old[0]?.viewport || {width: 612, height: 792};
    for (let index = 1; index <= count; index++) {
      const view = makePage(index);
      view.node.style.setProperty('--w', guess.width);
      view.node.style.setProperty('--h', guess.height);
      pages.push(view);
    }
    reader.replaceChildren(...pages.map(view => view.node));
    for (const view of pages) observer.observe(view.node);
    if (fresh) { zoomChoice = compact.matches ? 'fit' : 'auto'; zoomSelect.value = zoomChoice; paper.scrollTop = 0; }
  }
  for (const view of pages) view.pdfPage = null;
  hooks.document({...detail, fresh});
  const index = studio.page;
  pinned = index;
  void (async () => {
    try {
      await pageOf(pages[index - 1]);
      if (token !== generation) return;
      refreshScale();
      makeCurrent(index, true);
      if (fresh) paper.scrollTop = 0;
      else if (!isShown(pages[index - 1])) scrollToPage(index);
      pump();
      await measure(token);
      if (token === generation && query) void runSearch(false);
    } catch (error) { if (error?.name !== 'AbortError' && token === generation) console.warn(error); }
  })();
});
app.addEventListener('pdf-page', ({detail}) => { scrollToPage(detail.index, true); syncMarkup(); });
app.addEventListener('pdf-regions', () => {
  const regions = bridge()?.regions || [];
  for (const view of pages) {
    const own = regions.filter(region => region.selected && region.index === view.index);
    if (!own.length && !view.regions.childElementCount) continue;
    view.regions.replaceChildren(...own.map(({box}) => {
      const node = el('span');
      Object.assign(node.style, {left: box[0] * 100 + '%', top: box[1] * 100 + '%', width: (box[2] - box[0]) * 100 + '%', height: (box[3] - box[1]) * 100 + '%'});
      return node;
    }));
  }
});

// ---- Find in document -----------------------------------------------------

const searchInput = $('search');
const findCount = $('find-count');
let query = '';
let matches = []; // {page, pieces}
let active = -1;
let searchToken = 0;

async function runSearch(jump = true) {
  const token = ++searchToken;
  query = searchInput.value.trim();
  matches = [];
  active = -1;
  if (!query) { showFinds(); return; }
  const pdf = bridge()?.viewer;
  if (!pdf) return;
  findCount.textContent = 'Searching…';
  const from = bridge().page;
  for (const view of pages.slice()) {
    let content;
    try { content = await (await pdf.getPage(view.index)).getTextContent(); } catch { return; }
    if (token !== searchToken) return;
    for (const pieces of findMatches(indexText(content.items), query, 2000)) matches.push({page: view.index, pieces});
    if (matches.length > 5000) break;
  }
  active = matches.length ? Math.max(0, matches.findIndex(match => match.page >= from)) : -1;
  showFinds();
  if (jump && matches.length) revealMatch();
  if (!matches.length) bridge().status('No matching text. Scanned pages need OCR first.');
}
function showFinds() {
  findCount.textContent = query ? matches.length ? (active + 1) + ' of ' + matches.length : 'No matches' : '';
  for (const view of pages) drawFinds(view);
}
function drawFinds(view) {
  const own = matches.map((match, index) => ({...match, index})).filter(match => match.page === view.index);
  if (!own.length || !view.divs || !view.text.childElementCount) { view.finds.replaceChildren(); return; }
  const box = view.node.getBoundingClientRect();
  const nodes = [];
  for (const match of own) {
    const rects = [];
    for (const [item, start, end] of match.pieces) {
      const text = view.divs[item]?.firstChild;
      if (!text || end > text.length) continue;
      const range = document.createRange();
      range.setStart(text, start);
      range.setEnd(text, end);
      for (const rect of range.getClientRects()) rects.push([rect.left - box.left, rect.top - box.top, rect.width, rect.height]);
    }
    for (const [x, y, w, h] of mergeRects(rects)) {
      const node = el('span', {'data-active': match.index === active});
      placeBox(node, x / scale, y / scale, w / scale, h / scale);
      nodes.push(node);
    }
  }
  view.finds.replaceChildren(...nodes);
}
function revealMatch() {
  const match = matches[active];
  if (!match) return;
  showFinds();
  const view = pages[match.page - 1];
  if (view.pdfPage && !bridge().busy) makeCurrent(match.page, true);
  if (!isShown(view) || !view.canvas) scrollToPage(match.page);
  let tries = 0;
  const settle = () => {
    const node = view.finds.querySelector('[data-active]');
    if (node) node.scrollIntoView({block: 'center', inline: 'nearest', behavior: 'instant'});
    else if (tries++ < 40 && matches[active] === match) setTimeout(settle, 50);
  };
  settle();
}
export function stepMatch(direction) {
  if (searchInput.value.trim() !== query) { void runSearch(); return; }
  if (!matches.length) return;
  active = (active + direction + matches.length) % matches.length;
  revealMatch();
}
let searchTimer;
searchInput.addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => void runSearch(), 220); });
searchInput.onkeydown = event => {
  if (event.key === 'Enter') { event.preventDefault(); clearTimeout(searchTimer); stepMatch(event.shiftKey ? -1 : 1); }
  if (event.key === 'Escape') { searchInput.value = ''; void runSearch(); searchInput.blur(); }
};
$('find').onclick = () => stepMatch(1);
$('find-prev').onclick = () => stepMatch(-1);

// ---- Page number box ------------------------------------------------------

const position = $('position');
const pageBox = el('input', {id: 'page-number', type: 'text', inputmode: 'numeric', 'aria-label': 'Go to page', maxlength: '4', disabled: true});
const pageTotal = el('span', {id: 'page-total'});
position.after(pageBox, pageTotal);
position.classList.add('sr-only');
new MutationObserver(() => {
  const [page, total] = position.textContent.split(' / ');
  pageBox.disabled = !total;
  if (document.activeElement !== pageBox) pageBox.value = total ? page : '';
  pageTotal.textContent = total ? 'of ' + total : '';
}).observe(position, {childList: true, characterData: true, subtree: true});
pageBox.addEventListener('focus', () => pageBox.select());
pageBox.addEventListener('keydown', event => { if (event.key === 'Enter') pageBox.blur(); });
pageBox.addEventListener('change', () => {
  const index = Number(pageBox.value);
  if (Number.isInteger(index) && index >= 1 && index <= pages.length) bridge().go(index);
  else pageBox.value = bridge()?.page || '';
});
pageBox.addEventListener('blur', () => { pageBox.value = bridge()?.ready ? bridge().page : ''; });
