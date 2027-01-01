// Pagebrisk PDF: document scanner. Camera capture with automatic page detection,
// perspective correction, clean-up filters and multi-page PDF output, all on the device.
import {toGray, findDocument, scaleQuad, quadDrift, warp, applyFilter, FILTERS, pageSize, scanName, asksAgain, cameraSteps} from './scan-core.mjs';
import {buzz} from './touch.mjs';

const app = document.getElementById('pdf-app');
const bridge = () => globalThis.PDFStudioBridge;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const DETECT_WIDTH = 200;
const STEADY_FRAMES = 7;
const MAX_SIDE = 2200;

const MODES = [
  {id: 'document', name: 'Document', filter: 'auto'},
  {id: 'receipt', name: 'Receipt', filter: 'bw'},
  {id: 'whiteboard', name: 'Whiteboard', filter: 'auto'},
  {id: 'photo', name: 'Photo', filter: 'original'},
];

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
function glyph(d, size = 20) {
  const svg = document.createElementNS(SVG, 'svg');
  for (const [name, value] of Object.entries({viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': '1.9', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true'})) svg.setAttribute(name, value);
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', d);
  svg.append(path);
  return svg;
}
const ICONS = {
  close: 'M6 6l12 12M18 6 6 18',
  flash: 'M13 2 4 14h7l-1 8 9-12h-7Z',
  photos: 'M3 5h18v14H3ZM3 16l5-5 4 4 3-3 6 6',
  rotate: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  plus: 'M12 5v14M5 12h14',
  back: 'm15 5-7 7 7 7',
};

// ---- Markup ---------------------------------------------------------------

const video = el('video', {class: 'scan-video', playsinline: true, muted: true, autoplay: true, 'aria-hidden': 'true'});
video.muted = true;
const outline = document.createElementNS(SVG, 'svg');
outline.setAttribute('class', 'scan-outline');
outline.setAttribute('aria-hidden', 'true');
const polygon = document.createElementNS(SVG, 'polygon');
outline.append(polygon);
const hint = el('p', {class: 'scan-hint', role: 'status', 'aria-live': 'polite'});
const offText = el('p');
const offSteps = el('ol');
const askButton = el('button', {type: 'button', class: 'scan-ask', onclick: () => startCamera()}, 'Turn on camera');
const cameraOff = el('div', {class: 'scan-off', role: 'group', 'aria-labelledby': 'scan-off-title', hidden: true},
  el('h2', {id: 'scan-off-title', text: 'The camera is off'}),
  el('div', {role: 'status'}, offText, offSteps),
  askButton,
  el('button', {type: 'button', class: 'scan-secondary', onclick: () => photosInput.click()}, 'Use photos instead'));
const viewfinder = el('div', {class: 'scan-viewfinder'}, video, outline, hint, cameraOff);

const autoToggle = el('button', {type: 'button', class: 'scan-pill', 'aria-pressed': 'true', onclick: () => {
  const on = autoToggle.getAttribute('aria-pressed') !== 'true';
  autoToggle.setAttribute('aria-pressed', String(on));
  autoToggle.textContent = on ? 'Auto-capture on' : 'Auto-capture off';
  steady = 0;
}}, 'Auto-capture on');
const torchButton = el('button', {type: 'button', class: 'scan-round', 'aria-label': 'Flash', 'aria-pressed': 'false', hidden: true, onclick: toggleTorch}, glyph(ICONS.flash));
const modeGroup = el('div', {class: 'scan-modes', role: 'radiogroup', 'aria-label': 'What are you scanning?'},
  ...MODES.map(mode => el('button', {type: 'button', role: 'radio', 'data-mode': mode.id, 'aria-checked': String(mode.id === 'document'), onclick: () => setMode(mode.id)}, mode.name)));
const pagesButton = el('button', {type: 'button', class: 'scan-stack', 'aria-label': 'Review pages', disabled: true, onclick: () => showReview()},
  el('span', {class: 'scan-stack-count', text: '0'}));
const shutter = el('button', {type: 'button', class: 'scan-shutter', 'aria-label': 'Take photo', onclick: () => capture()}, el('span'));
const photosInput = el('input', {type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: () => importPhotos(photosInput.files)});
const photosButton = el('button', {type: 'button', class: 'scan-round scan-photos', 'aria-label': 'Import photos', onclick: () => photosInput.click()}, glyph(ICONS.photos));
const doneButton = el('button', {type: 'button', class: 'scan-done', disabled: true, onclick: () => showReview()}, 'Done');

const cameraView = el('section', {class: 'scan-camera', 'aria-label': 'Camera'},
  el('div', {class: 'scan-top'},
    el('button', {type: 'button', class: 'scan-round', 'aria-label': 'Close scanner', onclick: () => close()}, glyph(ICONS.close)),
    autoToggle, torchButton),
  viewfinder, modeGroup,
  el('div', {class: 'scan-bottom'}, el('div', {class: 'scan-left'}, pagesButton, photosButton), shutter, doneButton),
  photosInput);

const reviewTitle = el('h2', {id: 'scan-review-title', text: 'Review scan'});
const pageGrid = el('ol', {class: 'scan-pages', 'aria-label': 'Scanned pages'});
const filterGroup = el('div', {class: 'scan-filters', role: 'radiogroup', 'aria-label': 'Clean-up'},
  ...FILTERS.map(filter => el('button', {type: 'button', role: 'radio', 'data-filter': filter.id, 'aria-checked': 'false', onclick: () => setFilter(filter.id)}, filter.name)));
const reviewNote = el('p', {class: 'scan-note', role: 'status'});
const saveButton = el('button', {type: 'button', class: 'scan-save', onclick: () => savePdf()}, 'Save as PDF');
const reviewView = el('section', {class: 'scan-review', 'aria-labelledby': 'scan-review-title', hidden: true},
  el('div', {class: 'scan-review-top'},
    el('button', {type: 'button', class: 'scan-round', 'aria-label': 'Back to camera', onclick: () => showCamera()}, glyph(ICONS.back)),
    reviewTitle),
  reviewNote, pageGrid,
  el('div', {class: 'scan-review-bottom'},
    filterGroup,
    el('div', {class: 'scan-review-actions'},
      el('button', {type: 'button', class: 'scan-secondary', onclick: () => showCamera()}, glyph(ICONS.plus, 18), 'Add page'),
      saveButton)));

const dialog = el('dialog', {id: 'scanner', 'aria-label': 'Scan a document'}, cameraView, reviewView);
app.append(dialog);
dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });

// ---- State ----------------------------------------------------------------

let stream = null;
let track = null;
let timer = 0;
let mode = 'document';
let filter = 'auto';
let pages = []; // {flat: ImageData-like, rotation}
let lastQuad = null;
let steady = 0;
let capturing = false;
let cameraRequest = 0;
let captured = null; // where the last saved page was; auto-capture waits until it moves
let moved = 0;
let hintUntil = 0;
const detectCanvas = document.createElement('canvas');
const detectContext = detectCanvas.getContext('2d', {willReadFrequently: true});

function setMode(id) {
  mode = id;
  for (const button of modeGroup.children) button.setAttribute('aria-checked', String(button.dataset.mode === id));
  filter = MODES.find(item => item.id === id).filter;
}

/** Shows a hint; `hold` keeps it up for that many milliseconds. */
function setHint(text, hold = 0) {
  if (!hold && Date.now() < hintUntil) return;
  hintUntil = hold && Date.now() + hold;
  if (hint.textContent !== text) hint.textContent = text;
}

function updateCount() {
  pagesButton.querySelector('.scan-stack-count').textContent = String(pages.length);
  pagesButton.disabled = doneButton.disabled = !pages.length;
  pagesButton.setAttribute('aria-label', 'Review ' + pages.length + (pages.length === 1 ? ' page' : ' pages'));
  const last = pages.at(-1);
  if (last) {
    const thumb = render(last, 120);
    thumb.className = 'scan-stack-thumb';
    pagesButton.querySelector('canvas')?.remove();
    pagesButton.prepend(thumb);
  } else pagesButton.querySelector('canvas')?.remove();
}

// ---- Camera ---------------------------------------------------------------

const permissionState = () => navigator.permissions?.query({name: 'camera'}).then(({state}) => state, () => '') ?? '';

/** Says the camera was refused. `blocked` means asking again shows no question, so the settings have to change first. */
function showCameraOff(blocked) {
  const again = blocked && !offSteps.hidden && offSteps.childElementCount > 0;
  offText.textContent = again ? 'It is still blocked. Follow these steps, then tap Try again.'
    : blocked ? 'It is blocked, so you can’t be asked here. To turn it on:'
    : 'Tap Turn on camera, then choose Allow when you are asked.';
  offSteps.hidden = !blocked;
  offSteps.replaceChildren(...(blocked ? cameraSteps({
    userAgent: navigator.userAgent,
    touch: navigator.maxTouchPoints > 1,
    installed: matchMedia('(display-mode: standalone)').matches,
    platform: globalThis.PDFStudioNative?.platform,
  }) : []).map(text => el('li', {text})));
  askButton.textContent = blocked ? 'Try again' : 'Turn on camera';
  torchButton.hidden = true;
  cameraOff.hidden = false;
  cameraView.dataset.off = '';
  askButton.focus();
}

function hideCameraOff() {
  cameraOff.hidden = true;
  delete cameraView.dataset.off;
}

/** Asks for the camera if it is not allowed yet. Nothing may be awaited before asking: Safari only asks inside a tap. */
async function startCamera() {
  stopCamera();
  const request = cameraRequest;
  if (!navigator.mediaDevices?.getUserMedia) {
    setHint('This device has no camera access here. Import photos instead.');
    return false;
  }
  const tapped = navigator.userActivation?.isActive ?? true;
  const asked = performance.now();
  let granted;
  try {
    granted = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {facingMode: {ideal: 'environment'}, width: {ideal: 1920}, height: {ideal: 1440}},
    });
  } catch (error) {
    // Nobody answers a question this fast, so a quick refusal means it was never shown.
    const unasked = tapped && performance.now() - asked < 400;
    const state = error?.name === 'NotAllowedError' && await permissionState();
    if (request !== cameraRequest) return false;
    if (error?.name === 'NotAllowedError') showCameraOff(unasked || (state === 'denied' && !asksAgain(navigator.userAgent)));
    else {
      hideCameraOff();
      setHint('No camera found. Import photos instead.');
    }
    return false;
  }
  if (request !== cameraRequest) { // closed, or moved on to the review, while permission was pending
    granted.getTracks().forEach(item => item.stop());
    return false;
  }
  stream = granted;
  track = stream.getVideoTracks()[0];
  // The browser ends the picture when the permission is taken away. Ask for it again, or say how to turn it on.
  track.addEventListener('ended', () => { if (request === cameraRequest) void startCamera(); });
  hideCameraOff();
  offSteps.replaceChildren();
  video.srcObject = stream;
  await video.play().catch(() => {});
  if (request !== cameraRequest) return false;
  torchButton.hidden = !track.getCapabilities?.().torch;
  setHint('Point at a page');
  shutter.disabled = false;
  loop();
  return true;
}

function stopCamera() {
  cameraRequest++;
  clearTimeout(timer);
  timer = 0;
  stream?.getTracks().forEach(item => item.stop());
  stream = track = null;
  video.srcObject = null;
  lastQuad = captured = null;
  steady = moved = 0;
  polygon.setAttribute('points', '');
}

async function toggleTorch() {
  if (!track) return;
  const on = torchButton.getAttribute('aria-pressed') !== 'true';
  try {
    await track.applyConstraints({advanced: [{torch: on}]});
    torchButton.setAttribute('aria-pressed', String(on));
  } catch { torchButton.hidden = true; }
}

function detect(source, sourceWidth, sourceHeight) {
  const scale = DETECT_WIDTH / sourceWidth;
  detectCanvas.width = DETECT_WIDTH;
  detectCanvas.height = Math.max(1, Math.round(sourceHeight * scale));
  detectContext.drawImage(source, 0, 0, detectCanvas.width, detectCanvas.height);
  const small = detectContext.getImageData(0, 0, detectCanvas.width, detectCanvas.height);
  const quad = findDocument(toGray(small), small.width, small.height);
  return quad && scaleQuad(quad, 1 / scale);
}

function loop() {
  if (!stream || reviewView.hidden === false) return;
  if (video.readyState >= 2 && !capturing) {
    const quad = detect(video, video.videoWidth, video.videoHeight);
    drawOutline(quad);
    const side = Math.max(video.videoWidth, video.videoHeight);
    const drift = quadDrift(quad, lastQuad, side);
    if (captured) {
      moved = quadDrift(quad, captured, side) > 0.05 ? moved + 1 : 0;
      if (moved >= 3) captured = null;
    }
    steady = !captured && quad && drift < 0.015 ? steady + 1 : 0;
    lastQuad = quad;
    const auto = autoToggle.getAttribute('aria-pressed') === 'true';
    if (captured && auto) setHint('Page ' + pages.length + ' saved. Move to the next one.');
    else if (!quad) setHint('Point at a page on a darker surface');
    else if (auto && steady >= STEADY_FRAMES) { setHint('Captured'); void capture(); }
    else setHint(auto ? 'Hold still…' : 'Page found. Tap the button.');
  }
  timer = setTimeout(loop, 140);
}

function drawOutline(quad) {
  outline.setAttribute('viewBox', `0 0 ${video.videoWidth || 1} ${video.videoHeight || 1}`);
  polygon.setAttribute('points', quad ? quad.map(point => point.x.toFixed(1) + ',' + point.y.toFixed(1)).join(' ') : '');
  viewfinder.toggleAttribute('data-found', Boolean(quad));
}

function frameFrom(source, width, height) {
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext('2d', {willReadFrequently: true});
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

function addPage(frame, quad) {
  const corners = quad || [{x: 0, y: 0}, {x: frame.width, y: 0}, {x: frame.width, y: frame.height}, {x: 0, y: frame.height}];
  // Pull the corners in a little so the desk at the paper's edge does not show.
  const cx = corners.reduce((sum, point) => sum + point.x, 0) / 4;
  const cy = corners.reduce((sum, point) => sum + point.y, 0) / 4;
  const inset = corners.map(point => ({x: point.x + (cx - point.x) * 0.025, y: point.y + (cy - point.y) * 0.025}));
  pages.push({flat: quad ? warp(frame, inset) : frame, rotation: 0});
  updateCount();
}

async function capture() {
  if (capturing || !stream || video.readyState < 2) return;
  capturing = true;
  shutter.disabled = true;
  try {
    const frame = frameFrom(video, video.videoWidth, video.videoHeight);
    const quad = lastQuad && scaleQuad(lastQuad, frame.width / video.videoWidth);
    if (!reduceMotion.matches) {
      viewfinder.classList.remove('scan-flash');
      void viewfinder.offsetWidth;
      viewfinder.classList.add('scan-flash');
    }
    addPage(frame, quad);
    buzz('success');
    setHint('Page ' + pages.length + ' saved. Move to the next one.', 1500);
    captured = lastQuad;
    moved = 0;
  } finally {
    steady = 0;
    capturing = false;
    shutter.disabled = false;
  }
}

async function importPhotos(files) {
  const failed = [];
  for (const file of files) {
    try {
      const bitmap = await createImageBitmap(file, {imageOrientation: 'from-image'});
      const frame = frameFrom(bitmap, bitmap.width, bitmap.height);
      const quad = detect(bitmap, bitmap.width, bitmap.height);
      addPage(frame, quad && scaleQuad(quad, frame.width / bitmap.width));
      bitmap.close();
    } catch {
      failed.push(file.name);
    }
  }
  photosInput.value = '';
  const problem = failed.length ? 'Could not read ' + failed.join(', ') + '. Use JPEG or PNG photos.' : '';
  if (problem) setHint(problem, 6000);
  if (pages.length) showReview(problem);
}

// ---- Review ---------------------------------------------------------------

function render(page, maxSide = Infinity) {
  const {flat} = page;
  const copy = {width: flat.width, height: flat.height, data: new Uint8ClampedArray(flat.data)};
  applyFilter(copy, filter);
  const source = document.createElement('canvas');
  source.width = copy.width;
  source.height = copy.height;
  source.getContext('2d').putImageData(new ImageData(copy.data, copy.width, copy.height), 0, 0);
  const turned = page.rotation % 180 !== 0;
  const scale = Math.min(1, maxSide / Math.max(copy.width, copy.height));
  const out = document.createElement('canvas');
  out.width = Math.round((turned ? copy.height : copy.width) * scale);
  out.height = Math.round((turned ? copy.width : copy.height) * scale);
  const context = out.getContext('2d');
  context.translate(out.width / 2, out.height / 2);
  context.rotate(page.rotation * Math.PI / 180);
  context.scale(scale, scale);
  context.drawImage(source, -copy.width / 2, -copy.height / 2);
  return out;
}

function renderReview() {
  reviewTitle.textContent = pages.length === 1 ? 'Review 1 page' : 'Review ' + pages.length + ' pages';
  for (const button of filterGroup.children) button.setAttribute('aria-checked', String(button.dataset.filter === filter));
  pageGrid.replaceChildren(...pages.map((page, index) => {
    const preview = render(page, 520);
    preview.setAttribute('role', 'img');
    preview.setAttribute('aria-label', 'Page ' + (index + 1));
    return el('li', {class: 'scan-page'}, preview,
      el('div', {class: 'scan-page-bar'},
        el('span', {text: String(index + 1)}),
        el('button', {type: 'button', class: 'scan-icon', 'aria-label': 'Rotate page ' + (index + 1), onclick: () => { page.rotation = (page.rotation + 90) % 360; renderReview(); }}, glyph(ICONS.rotate, 18)),
        el('button', {type: 'button', class: 'scan-icon', 'aria-label': 'Delete page ' + (index + 1), onclick: () => {
          pages.splice(index, 1);
          updateCount();
          if (pages.length) renderReview(); else showCamera();
        }}, glyph(ICONS.trash, 18))));
  }));
  saveButton.disabled = !pages.length;
}

function setFilter(id) {
  filter = id;
  renderReview();
}

function showReview(note = '') {
  if (!pages.length) return;
  reviewNote.textContent = note;
  stopCamera();
  cameraView.hidden = true;
  reviewView.hidden = false;
  renderReview();
  saveButton.focus();
}

function showCamera() {
  reviewView.hidden = true;
  cameraView.hidden = false;
  hideCameraOff();
  offSteps.replaceChildren();
  shutter.focus();
  void startCamera();
}

const toBlob = canvas => new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.86));

async function savePdf() {
  const studio = bridge();
  if (!studio || !pages.length) return;
  saveButton.disabled = true;
  saveButton.textContent = 'Making PDF…';
  try {
    const pdf = await studio.lib.PDFDocument.create();
    pdf.setTitle(scanName(new Date()).replace(/\.pdf$/, ''));
    pdf.setProducer('Pagebrisk PDF scanner');
    for (const page of pages) {
      const canvas = render(page);
      const image = await pdf.embedJpg(await (await toBlob(canvas)).arrayBuffer());
      const size = pageSize(canvas.width, canvas.height);
      pdf.addPage([size.width, size.height]).drawImage(image, {x: 0, y: 0, width: size.width, height: size.height});
    }
    const bytes = await pdf.save();
    const file = new File([bytes], scanName(new Date()), {type: 'application/pdf'});
    // Keep the pages until the PDF is really open: the person can still choose to keep the current one.
    let opened = false;
    const confirmOpened = ({detail}) => { if (detail.file === file) opened = true; };
    app.addEventListener('pdf-opened', confirmOpened);
    await studio.open(file);
    app.removeEventListener('pdf-opened', confirmOpened);
    if (!opened) studio.download(bytes, file.name);
    pages = [];
    updateCount();
    close();
    if (!opened) studio.status('Your open PDF was kept. The scan was downloaded as ' + file.name + '.');
  } catch (error) {
    reviewNote.textContent = 'Could not make the PDF: ' + (error?.message || error);
  } finally {
    saveButton.disabled = false;
    saveButton.textContent = 'Save as PDF';
  }
}

// ---- Open and close -------------------------------------------------------

export function openScanner() {
  if (dialog.open) return;
  setMode(mode);
  dialog.showModal();
  if (pages.length) showReview();
  else showCamera();
}

function close() {
  if (pages.length && !confirm('Discard ' + (pages.length === 1 ? 'this scanned page' : 'these ' + pages.length + ' scanned pages') + '?')) return;
  pages = [];
  updateCount();
  stopCamera();
  dialog.close();
}

document.addEventListener('visibilitychange', () => {
  if (!dialog.open || reviewView.hidden === false) return;
  if (document.hidden) stopCamera();
  else if (cameraOff.hidden) void startCamera();
  else void startIfAllowed();
});

/** After a refusal, start by itself only once the camera is allowed. Otherwise the person asks with the button. */
async function startIfAllowed() {
  if (await permissionState() === 'granted' && dialog.open && !cameraOff.hidden && !cameraView.hidden) void startCamera();
}
navigator.permissions?.query({name: 'camera'}).then(status => status.addEventListener('change', startIfAllowed), () => {});

globalThis.PDFStudioScanner = Object.freeze({open: openScanner});
