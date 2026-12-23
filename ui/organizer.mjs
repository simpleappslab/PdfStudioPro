// PDF Studio Pro: arrange pages on a full-screen grid. Nothing changes until Apply, and Apply is one undo step.
import {el, icon, bridge, isTyping} from './dom.mjs';
import {applyPlan, moveItems} from './organizer-core.mjs';
import {buzz} from './touch.mjs';

const app = document.getElementById('pdf-app');
let items = []; // {key, source: 0 for this document or an added file, page: index, turn, view}
let sources = []; // {bytes, pdf, task}
let chosen = new Set();
let anchor = 0;
let nextKey = 1;
let baseline = '';
let base = null;

const count = el('output', {class: 'organizer-count', role: 'status'});
const grid = el('ol', {class: 'organizer-grid', 'aria-label': 'Pages'});
const picker = el('input', {type: 'file', accept: 'application/pdf,image/png,image/jpeg', multiple: true, hidden: true});
const tool = (name, label, action, options = {}) => el('button', {type: 'button', 'data-action': name, onclick: action, ...options}, icon(name, 19), el('span', {text: label}));
const apply = el('button', {type: 'button', class: 'primary', text: 'Apply', onclick: () => void commit()});
const tools = el('div', {class: 'organizer-tools', role: 'toolbar', 'aria-label': 'Page actions'},
  tool('rotate', 'Rotate', () => turn()), tool('copy', 'Duplicate', () => duplicate()),
  tool('extract', 'Extract', () => void extract()), tool('trash', 'Delete', () => remove()),
  tool('plus', 'Insert', () => picker.click(), {'data-always': true}));
const dialog = el('dialog', {id: 'organizer', 'aria-labelledby': 'organizer-title'},
  el('header', {class: 'organizer-head'},
    el('button', {type: 'button', class: 'organizer-cancel', text: 'Cancel', onclick: () => void close()}),
    el('div', {class: 'organizer-heading'}, el('h2', {id: 'organizer-title', text: 'Organize pages'}), count), apply),
  el('div', {class: 'organizer-bar'}, el('button', {type: 'button', class: 'organizer-all', text: 'Select all', onclick: () => { chosen = chosen.size === items.length ? new Set() : new Set(items.map(item => item.key)); refresh(); }}), tools),
  el('div', {class: 'organizer-scroll'}, grid), picker);
app.append(dialog);

const signature = () => items.map(item => item.source + ':' + item.page + ':' + item.turn % 360).join();
const changed = () => signature() !== baseline;

const seen = new IntersectionObserver(entries => {
  for (const {target, isIntersecting} of entries) if (isIntersecting) { seen.unobserve(target); void paint(items.find(item => String(item.key) === target.dataset.key)); }
}, {root: dialog.querySelector('.organizer-scroll'), rootMargin: '300px'});
let painting = Promise.resolve();
function paint(item) {
  if (!item) return;
  painting = painting.then(async () => {
    if (!dialog.open) return;
    const page = await sources[item.source].pdf.getPage(item.page + 1);
    const unit = page.getViewport({scale: 1});
    const view = page.getViewport({scale: 340 / Math.max(unit.width, unit.height)});
    const canvas = el('canvas');
    canvas.width = Math.ceil(view.width);
    canvas.height = Math.ceil(view.height);
    await page.render({canvas, viewport: view, annotationMode: bridge().pdfjs.AnnotationMode.ENABLE}).promise;
    item.canvas = canvas;
    item.node?.querySelector('.organizer-sheet').replaceChildren(canvas);
  }).catch(() => {});
}
function cell(item) {
  if (item.node) return item.node;
  const sheet = el('span', {class: 'organizer-sheet'}, item.canvas || null);
  item.node = el('li', {'data-key': item.key}, el('button', {type: 'button', class: 'organizer-page', 'data-key': item.key},
    sheet, el('span', {class: 'organizer-tick', 'aria-hidden': 'true'}, icon('check', 14)), el('span', {class: 'organizer-number'})));
  if (!item.canvas) seen.observe(item.node);
  return item.node;
}
function refresh() {
  const focused = document.activeElement?.closest?.('.organizer-page');
  const nodes = items.map(cell);
  if (nodes.length !== grid.children.length || nodes.some((node, index) => grid.children[index] !== node)) grid.replaceChildren(...nodes);
  items.forEach((item, index) => {
    const on = chosen.has(item.key);
    const button = item.node.firstChild;
    button.setAttribute('aria-pressed', String(on));
    button.setAttribute('aria-label', 'Page ' + (index + 1));
    button.querySelector('.organizer-number').textContent = index + 1;
    button.querySelector('.organizer-sheet').dataset.turn = (item.turn % 360 + 360) % 360;
  });
  if (focused?.isConnected) focused.focus({preventScroll: true});
  count.textContent = chosen.size ? chosen.size + ' of ' + items.length + ' selected' : items.length + (items.length === 1 ? ' page' : ' pages');
  for (const button of tools.children) button.disabled = !button.hasAttribute('data-always') && !chosen.size;
  dialog.querySelector('.organizer-all').textContent = chosen.size === items.length ? 'Select none' : 'Select all';
  apply.disabled = !changed();
}

const pick = () => items.filter(item => chosen.has(item.key));
function turn() { for (const item of pick()) item.turn += 90; refresh(); }
function duplicate() {
  const copies = new Set();
  items = items.flatMap(item => {
    if (!chosen.has(item.key)) return [item];
    const copy = {key: nextKey++, source: item.source, page: item.page, turn: item.turn};
    copies.add(copy.key);
    return [item, copy];
  });
  chosen = copies;
  refresh();
}
function remove() {
  if (chosen.size === items.length) { count.textContent = 'Keep at least one page.'; return; }
  items = items.filter(item => !chosen.has(item.key));
  chosen = new Set();
  refresh();
}
async function extract() {
  const list = pick();
  await safely(async () => {
    const {lib, engine} = bridge();
    const bytes = await applyPlan(lib, engine, sources.map(source => source.bytes), list, {copy: true});
    bridge().download(bytes, bridge().name + '-pages.pdf');
    count.textContent = 'Saved ' + list.length + (list.length === 1 ? ' page' : ' pages') + ' as a new PDF.';
  });
}
picker.addEventListener('change', async () => {
  const files = [...picker.files];
  picker.value = '';
  await safely(async () => {
    const at = chosen.size ? Math.max(...items.map((item, index) => chosen.has(item.key) ? index : -1)) + 1 : items.length;
    const added = [];
    for (const file of files) {
      let bytes = new Uint8Array(await file.arrayBuffer());
      const {lib} = bridge();
      if (/^image\//.test(file.type)) {
        const doc = await lib.PDFDocument.create();
        const image = file.type === 'image/png' ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
        const fit = Math.min(595.28 / image.width, 841.89 / image.height);
        doc.addPage([image.width * fit, image.height * fit]).drawImage(image, {x: 0, y: 0, width: image.width * fit, height: image.height * fit});
        bytes = await doc.save();
      }
      let doc;
      try { doc = await bridge().engine.open(bytes); } catch (error) { throw Error(/encrypt/i.test(error.message) ? file.name + ' is password protected. Remove the password first.' : file.name + ' could not be read.'); }
      const task = bridge().readPdf(bytes);
      sources.push({bytes, task, pdf: await task.promise});
      for (let page = 0; page < doc.getPageCount(); page++) added.push({key: nextKey++, source: sources.length - 1, page, turn: 0});
    }
    items.splice(at, 0, ...added);
    chosen = new Set(added.map(item => item.key));
    refresh();
    added[0] && cell(added[0]).scrollIntoView({block: 'nearest'});
  });
});
async function safely(work) {
  dialog.setAttribute('aria-busy', 'true');
  try { await work(); } catch (error) { count.textContent = error.message || 'That did not work.'; }
  dialog.removeAttribute('aria-busy');
}

// Drag to reorder: mouse drags at once, touch after a short hold so the grid still scrolls.
let hold = null;
const marker = el('i', {class: 'organizer-marker'});
grid.addEventListener('pointerdown', event => {
  const node = event.target.closest('li');
  if (!node || event.button !== 0 || !event.isPrimary) return;
  const key = Number(node.dataset.key);
  hold = {key, x: event.clientX, y: event.clientY, id: event.pointerId, touch: event.pointerType === 'touch', active: false};
  if (hold.touch) hold.timer = setTimeout(() => { if (hold) begin(); }, 280);
});
function begin() {
  hold.active = true;
  if (!chosen.has(hold.key)) { chosen = new Set([hold.key]); refresh(); }
  grid.dataset.dragging = '';
  for (const item of items) item.node.toggleAttribute('data-lifted', chosen.has(item.key));
  try { grid.setPointerCapture(hold.id); } catch { /* the finger already left */ }
  buzz();
}
grid.addEventListener('pointermove', event => {
  if (!hold || event.pointerId !== hold.id) return;
  if (!hold.active) {
    if (Math.hypot(event.clientX - hold.x, event.clientY - hold.y) < 6) return;
    if (hold.touch) { clearTimeout(hold.timer); hold = null; return; }
    begin();
  }
  const scroller = grid.parentElement, frame = scroller.getBoundingClientRect();
  if (event.clientY < frame.top + 50) scroller.scrollTop -= 14; else if (event.clientY > frame.bottom - 50) scroller.scrollTop += 14;
  const over = document.elementsFromPoint(event.clientX, event.clientY).find(node => node.matches?.('.organizer-grid > li'));
  if (!over) return;
  const box = over.getBoundingClientRect(), after = event.clientX > box.left + box.width / 2;
  hold.to = items.findIndex(item => item.node === over) + (after ? 1 : 0);
  marker.dataset.side = after ? 'after' : 'before';
  over.append(marker);
});
grid.addEventListener('touchmove', event => { if (hold?.active) event.preventDefault(); }, {passive: false});
grid.addEventListener('contextmenu', event => event.preventDefault());
let dragged = false;
function drop(cancelled) {
  if (!hold) return;
  clearTimeout(hold.timer);
  const {active, to} = hold;
  hold = null;
  marker.remove();
  delete grid.dataset.dragging;
  for (const item of items) item.node?.removeAttribute('data-lifted');
  dragged = active;
  setTimeout(() => { dragged = false; }, 60);
  if (active && !cancelled && to !== undefined) { items = moveItems(items, item => chosen.has(item.key), to); refresh(); }
}
grid.addEventListener('pointerup', () => drop(false));
grid.addEventListener('pointercancel', () => drop(true));
grid.addEventListener('click', event => {
  const button = event.target.closest('.organizer-page');
  if (!button || dragged) return;
  const index = items.findIndex(item => item.key === Number(button.dataset.key));
  if (event.shiftKey) {
    const [from, to] = [Math.min(anchor, index), Math.max(anchor, index)];
    for (const item of items.slice(from, to + 1)) chosen.add(item.key);
  } else if (chosen.has(items[index].key)) chosen.delete(items[index].key);
  else chosen.add(items[index].key);
  anchor = index;
  refresh();
});
dialog.addEventListener('keydown', event => {
  if (isTyping(event.target)) return;
  const at = items.findIndex(item => item.node?.contains(document.activeElement));
  const command = event.ctrlKey || event.metaKey;
  if (command && event.key.toLowerCase() === 'a') { event.preventDefault(); chosen = new Set(items.map(item => item.key)); refresh(); return; }
  if ((event.key === 'Delete' || event.key === 'Backspace') && chosen.size) { event.preventDefault(); remove(); return; }
  if (at < 0 || !event.key.startsWith('Arrow')) return;
  event.preventDefault();
  const columns = Math.max(1, getComputedStyle(grid).gridTemplateColumns.split(' ').length);
  const step = {ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns}[event.key];
  if (event.altKey) {
    if (!chosen.has(items[at].key)) chosen = new Set([items[at].key]);
    const list = items.map((item, index) => chosen.has(item.key) ? index : -1).filter(index => index >= 0);
    items = moveItems(items, item => chosen.has(item.key), Math.max(0, Math.min(items.length, step < 0 ? list[0] + step : list.at(-1) + 1 + step)));
    refresh();
  } else items[Math.max(0, Math.min(items.length - 1, at + step))].node.firstChild.focus();
});

export async function openOrganizer() {
  const studio = bridge();
  if (!studio?.ready || dialog.open) return;
  // Save open edits first so the grid shows them.
  await studio.run(async () => {
    base = studio.data;
    sources = [{bytes: base, pdf: studio.viewer}];
    items = Array.from({length: studio.viewer.numPages}, (_, page) => ({key: nextKey++, source: 0, page, turn: 0}));
    baseline = signature();
    chosen = new Set();
    anchor = studio.page - 1;
    grid.replaceChildren();
  });
  if (base !== bridge().data) return;
  dialog.showModal();
  refresh();
  const here = items[studio.page - 1]?.node;
  here?.scrollIntoView({block: 'center'});
  here?.firstChild.focus({preventScroll: true});
}
let asked = false;
function close() {
  if (changed() && !asked) {
    asked = true;
    count.textContent = 'Your page changes are not applied. Tap Cancel again to discard them.';
    setTimeout(() => { asked = false; }, 4000);
    return;
  }
  dialog.close();
}
dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
dialog.addEventListener('close', () => {
  asked = false;
  for (const source of sources.slice(1)) void source.task.destroy();
  sources = [];
  items = [];
  grid.replaceChildren();
});
async function commit() {
  await safely(async () => {
    const studio = bridge();
    const plan = items.map(({source, page, turn}) => ({source, page, turn}));
    const total = plan.length;
    const bytes = await applyPlan(studio.lib, studio.engine, sources.map(source => source.bytes), plan);
    dialog.close();
    await studio.run(async () => {
      if (studio.data !== base) throw Error('The document changed. Open the organizer again.');
      await studio.change(bytes, {index: Math.min(studio.page, total)});
      studio.status('Pages updated. Undo brings the old order back.');
    });
  });
}
globalThis.PDFStudioOrganizer = {open: openOrganizer};
const opener = el('button', {type: 'button', id: 'open-organizer', onclick: () => void openOrganizer()}, icon('grid', 17), el('span', {text: 'Organize'}));
document.querySelector('.page-order')?.append(opener);
const ready = () => { opener.disabled = !bridge()?.ready; };
app.addEventListener('pdf-document', ready);
ready();
