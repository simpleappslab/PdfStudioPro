// PDF Studio Pro: premium tools, plan gating and licence activation.
import config from './plans.config.mjs';
import {zipSync, strToU8} from './vendor/fflate.mjs';
import {
  fillTemplate, batesLabel, toPagePoint, displaySize, anchor, cropBox,
  paragraphsFromItems, buildDocx, rowsFromItems, toCsv, verifyLicense, consumeTrial,
} from './pro-core.mjs';

const app = document.getElementById('pdf-app');
const LICENSE_KEY = 'pdfstudio.license';
const USAGE_KEY = 'pdfstudio.pro-usage';
let license = null;

const bridge = () => globalThis.PDFStudioBridge;
const status = message => bridge()?.status(message);
const read = key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } };
const today = () => new Date().toISOString().slice(0, 10);

function el(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (name === 'text') node.textContent = value;
    else if (value === true) node.setAttribute(name, '');
    else if (value !== false && value != null) node.setAttribute(name, value);
  }
  node.append(...children.filter(Boolean));
  return node;
}

// ---- Plan gating ----------------------------------------------------------

async function restoreLicense() {
  const stored = read(LICENSE_KEY);
  if (!stored) return;
  try {
    license = await verifyLicense(stored, config.licensePublicKey);
  } catch {
    license = null;
  }
  renderPlanState();
}

function entitled() {
  return Boolean(license);
}

/** Run a Pro feature: licensed users always, others while daily free uses remain. */
function pro(label, operation) {
  return () => {
    const studio = bridge();
    if (!studio?.ready) {
      status('Open a PDF first.');
      return;
    }
    if (studio.busy) return;
    let note = '';
    if (!entitled()) {
      const result = consumeTrial(read(USAGE_KEY), today(), config.trialUsesPerDay);
      if (!result.allowed) {
        openPlans(label + ' is a Pro tool. You have used today\'s free tries.');
        return;
      }
      write(USAGE_KEY, result.usage);
      note = ' ' + result.remaining + ' free Pro ' + (result.remaining === 1 ? 'use' : 'uses') + ' left today.';
      renderPlanState();
    }
    void studio.run(async () => {
      const message = await operation(studio);
      if (message) status(message + note);
    });
  };
}

// ---- Shared helpers -------------------------------------------------------

function pageIndices(text, count) {
  const value = text.trim().toLowerCase();
  if (!value || value === 'all') return [...Array(count).keys()];
  return [...new Set(bridge().core.pageRange(value, count))];
}

async function openDoc(studio) {
  return studio.engine.open(studio.data);
}

function safeText(font, text) {
  // Standard fonts only cover WinAnsi; swap anything else for "?" rather than failing.
  return [...text].map(char => {
    try { font.encodeText(char); return char; } catch { return '?'; }
  }).join('');
}

function drawUpright(studio, page, text, {position, size, font, color, opacity = 1, margin = 28}) {
  const {degrees} = studio.lib;
  const rotation = page.getRotation().angle;
  const box = page.getCropBox();
  const visual = displaySize(rotation, box);
  const width = font.widthOfTextAtSize(text, size);
  const origin = typeof position === 'string' ? anchor(position, visual, width, size, margin) : position;
  const point = toPagePoint(rotation, box, origin.x, origin.y);
  page.drawText(text, {x: point.x, y: point.y, size, font, color, opacity, rotate: degrees(rotation)});
  return {origin, width, rotation, box};
}

const hexColor = (lib, hex) => {
  const value = Number.parseInt(hex.slice(1), 16);
  return lib.rgb((value >> 16 & 255) / 255, (value >> 8 & 255) / 255, (value & 255) / 255);
};

async function pageItems(studio, index) {
  const page = await studio.viewer.getPage(index + 1);
  const content = await page.getTextContent();
  page.cleanup();
  return content.items;
}

// ---- Tools ----------------------------------------------------------------

async function headerFooter(studio) {
  const template = document.getElementById('pro-hf-text').value.trim();
  if (!template) throw Error('Enter header or footer text, for example Page {page} of {total}.');
  const position = document.getElementById('pro-hf-position').value;
  const size = Math.min(Math.max(Number(document.getElementById('pro-hf-size').value) || 10, 6), 48);
  const useBates = document.getElementById('pro-bates').checked;
  const prefix = document.getElementById('pro-bates-prefix').value.slice(0, 40);
  const start = Number(document.getElementById('pro-bates-start').value);
  const digits = Number(document.getElementById('pro-bates-digits').value);
  if (template.includes('{bates}') && !useBates) throw Error('Turn on Bates numbering to use {bates}.');
  const doc = await openDoc(studio);
  const font = await doc.embedFont(studio.lib.StandardFonts.Helvetica);
  const total = doc.getPageCount();
  const indices = pageIndices(document.getElementById('pro-hf-pages').value, total);
  const color = hexColor(studio.lib, document.getElementById('pro-hf-color').value);
  const date = new Date().toLocaleDateString();
  indices.forEach((index, order) => {
    const values = {page: index + 1, total, date, file: studio.name, bates: useBates ? batesLabel(prefix, start + order, digits) : ''};
    let text = safeText(font, fillTemplate(template, values));
    if (useBates && !template.includes('{bates}')) text = (text + '  ' + values.bates).trim();
    drawUpright(studio, doc.getPage(index), text, {position, size, font, color});
  });
  await studio.change(await doc.save());
  return 'Added ' + (useBates ? 'Bates numbers and ' : '') + 'header or footer text to ' + indices.length + ' pages.';
}

const STAMPS = {
  approved: ['APPROVED', '#16794f'],
  draft: ['DRAFT', '#5d6683'],
  confidential: ['CONFIDENTIAL', '#b3243f'],
  paid: ['PAID', '#16794f'],
  rejected: ['REJECTED', '#b3243f'],
  received: ['RECEIVED', '#3b46b8'],
};

async function stamp(studio) {
  const choice = document.getElementById('pro-stamp').value;
  const custom = document.getElementById('pro-stamp-text').value.trim();
  const [label, hex] = choice === 'custom' ? [custom.toUpperCase(), '#3b46b8'] : STAMPS[choice];
  if (!label) throw Error('Enter the custom stamp text.');
  const doc = await openDoc(studio);
  const font = await doc.embedFont(studio.lib.StandardFonts.HelveticaBold);
  const small = await doc.embedFont(studio.lib.StandardFonts.Helvetica);
  const page = doc.getPage(studio.page - 1);
  const color = hexColor(studio.lib, hex);
  const text = safeText(font, label.slice(0, 40));
  const size = 22;
  const rotation = page.getRotation().angle;
  const box = page.getCropBox();
  const visual = displaySize(rotation, box);
  const width = font.widthOfTextAtSize(text, size);
  const dateText = new Date().toLocaleDateString(undefined, {year: 'numeric', month: 'short', day: 'numeric'});
  const frameWidth = Math.max(width, small.widthOfTextAtSize(dateText, 9)) + 24;
  const frameHeight = size + 26;
  const left = Math.max(12, visual.width - frameWidth - 36);
  const bottom = Math.max(12, visual.height - frameHeight - 36);
  const corner = toPagePoint(rotation, box, left, bottom);
  page.drawRectangle({
    x: corner.x, y: corner.y, width: frameWidth, height: frameHeight, rotate: studio.lib.degrees(rotation),
    borderColor: color, borderWidth: 2.5, opacity: 0, borderOpacity: .9,
  });
  drawUpright(studio, page, text, {position: {x: left + 12, y: bottom + 17}, size, font, color, opacity: .9});
  drawUpright(studio, page, dateText, {position: {x: left + 12, y: bottom + 6}, size: 9, font: small, color, opacity: .9});
  await studio.change(await doc.save());
  return 'Stamped page ' + studio.page + ' as ' + text + '.';
}

async function insertBlank(studio) {
  const doc = await openDoc(studio);
  const source = doc.getPage(studio.page - 1);
  const {width, height} = source.getSize();
  const added = doc.insertPage(studio.page, [width, height]);
  added.setRotation(source.getRotation());
  await studio.change(await doc.save(), {index: studio.page + 1});
  return 'Inserted a blank page after page ' + (studio.page - 1) + '.';
}

async function duplicatePage(studio) {
  const doc = await openDoc(studio);
  const [copy] = await doc.copyPages(doc, [studio.page - 1]);
  doc.insertPage(studio.page, copy);
  const from = studio.page;
  await studio.change(await doc.save(), {index: from + 1});
  return 'Duplicated page ' + from + '.';
}

async function cropPages(studio) {
  const margin = Number(document.getElementById('pro-crop').value);
  const doc = await openDoc(studio);
  const indices = pageIndices(document.getElementById('pro-crop-pages').value, doc.getPageCount());
  for (const index of indices) {
    const page = doc.getPage(index);
    const next = cropBox(page.getCropBox(), margin);
    page.setCropBox(next.x, next.y, next.width, next.height);
  }
  await studio.change(await doc.save());
  return 'Cropped ' + margin + ' pt from ' + indices.length + ' pages.';
}

async function textPages(studio) {
  const pages = [];
  for (let index = 0; index < studio.viewer.numPages; index++) pages.push(await pageItems(studio, index));
  if (!pages.some(items => items.some(item => item.str?.trim()))) {
    throw Error('This PDF has no selectable text. Run OCR under OCR and redaction first, then add the search layer.');
  }
  return pages;
}

async function exportWord(studio) {
  if (studio.encrypted && !confirm('Export the text to an unprotected Word file?')) return '';
  const pages = (await textPages(studio)).map(paragraphsFromItems);
  studio.download(buildDocx(pages, {zipSync, strToU8}, studio.name), studio.name + '.docx',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  return 'Word download requested. Layout is simplified to editable paragraphs.';
}

async function exportExcel(studio) {
  if (studio.encrypted && !confirm('Export the text to an unprotected spreadsheet?')) return '';
  const pages = await textPages(studio);
  const rows = [];
  pages.forEach((items, index) => {
    if (pages.length > 1) rows.push(['Page ' + (index + 1)]);
    rows.push(...rowsFromItems(items));
    if (pages.length > 1) rows.push([]);
  });
  studio.download(toCsv(rows), studio.name + '.csv', 'text/csv;charset=utf-8');
  return 'Spreadsheet (CSV) download requested. Columns follow gaps in the text.';
}

// ---- Interface ------------------------------------------------------------

const positions = [
  ['bottom-center', 'Bottom centre'], ['bottom-right', 'Bottom right'], ['bottom-left', 'Bottom left'],
  ['top-center', 'Top centre'], ['top-right', 'Top right'], ['top-left', 'Top left'],
];

function select(id, options, selected) {
  return el('select', {id}, ...options.map(([value, label]) => el('option', {value, selected: value === selected, text: label})));
}

function button(label, handler, attributes = {}) {
  const node = el('button', {type: 'button', ...attributes, text: label});
  node.addEventListener('click', handler);
  return node;
}

function buildPanel() {
  const tools = document.getElementById('document-tools');
  const heading = tools.querySelector('.panel-heading');
  const badge = el('span', {class: 'pro-badge', text: 'Pro'});
  const panel = el('details', {id: 'pro-tools'},
    el('summary', {}, 'Pro tools ', badge),
    el('p', {id: 'pro-plan-note', class: 'pro-note'}),
    el('details', {id: 'pro-numbering', class: 'pro-group'},
      el('summary', {text: 'Page numbers, headers and Bates'}),
      el('label', {}, 'Text', el('input', {id: 'pro-hf-text', value: 'Page {page} of {total}', maxlength: '200'})),
      el('p', {class: 'pro-hint', text: 'Use {page}, {total}, {date}, {file} or {bates}.'}),
      el('div', {class: 'field-row'},
        el('label', {}, 'Position', select('pro-hf-position', positions, 'bottom-center')),
        el('label', {}, 'Size (pt)', el('input', {id: 'pro-hf-size', type: 'number', value: '10', min: '6', max: '48'}))),
      el('div', {class: 'field-row'},
        el('label', {}, 'Pages', el('input', {id: 'pro-hf-pages', value: 'all', maxlength: '2000'})),
        el('label', {}, 'Color', el('input', {id: 'pro-hf-color', type: 'color', value: '#384160'}))),
      el('label', {class: 'pro-check'}, el('input', {id: 'pro-bates', type: 'checkbox'}), 'Bates numbering'),
      el('div', {class: 'field-row pro-bates-fields'},
        el('label', {}, 'Prefix', el('input', {id: 'pro-bates-prefix', value: 'DOC-', maxlength: '40'})),
        el('label', {}, 'Start', el('input', {id: 'pro-bates-start', type: 'number', value: '1', min: '0'})),
        el('label', {}, 'Digits', el('input', {id: 'pro-bates-digits', type: 'number', value: '6', min: '1', max: '12'}))),
      button('Apply to pages', pro('Headers and Bates numbering', headerFooter), {class: 'pro-action'})),
    el('details', {id: 'pro-stamps', class: 'pro-group'},
      el('summary', {text: 'Stamps'}),
      el('div', {class: 'field-row'},
        el('label', {}, 'Stamp', select('pro-stamp', [...Object.entries(STAMPS).map(([id, [label]]) => [id, label[0] + label.slice(1).toLowerCase()]), ['custom', 'Custom…']], 'approved')),
        el('label', {}, 'Custom text', el('input', {id: 'pro-stamp-text', maxlength: '40', placeholder: 'e.g. Reviewed'}))),
      button('Stamp current page', pro('Stamps', stamp), {class: 'pro-action'})),
    el('details', {id: 'pro-pages', class: 'pro-group'},
      el('summary', {text: 'Pages'}),
      el('div', {class: 'tool-grid'},
        button('Insert blank', pro('Insert page', insertBlank)),
        button('Duplicate', pro('Duplicate page', duplicatePage))),
      el('div', {class: 'field-row'},
        el('label', {}, 'Crop margin (pt)', el('input', {id: 'pro-crop', type: 'number', value: '18', min: '0', max: '300'})),
        el('label', {}, 'Pages', el('input', {id: 'pro-crop-pages', value: 'all', maxlength: '2000'}))),
      button('Crop pages', pro('Crop pages', cropPages))),
    el('details', {id: 'pro-convert', class: 'pro-group'},
      el('summary', {text: 'Convert'}),
      el('div', {class: 'tool-grid'},
        button('PDF to Word', pro('PDF to Word', exportWord)),
        button('PDF to Excel', pro('PDF to Excel', exportExcel))),
      el('p', {class: 'pro-hint', text: 'Conversion runs on this device. Scanned pages need OCR first.'})),
  );
  if (heading) heading.after(panel);
  else tools.prepend(panel);

  const batesFields = panel.querySelector('.pro-bates-fields');
  const bates = panel.querySelector('#pro-bates');
  const syncBates = () => { batesFields.hidden = !bates.checked; };
  bates.addEventListener('change', syncBates);
  syncBates();
  const stampChoice = panel.querySelector('#pro-stamp');
  const stampText = panel.querySelector('#pro-stamp-text').closest('label');
  const syncStamp = () => { stampText.hidden = stampChoice.value !== 'custom'; };
  stampChoice.addEventListener('change', syncStamp);
  syncStamp();
}

let dialog;

function buildDialog() {
  const cards = config.plans.map(plan => {
    const links = [];
    if (plan.id !== 'free') {
      for (const [href, label] of [[plan.checkout, plan.id === 'pro' ? 'Monthly' : 'Buy ' + plan.name], [plan.checkoutYearly, 'Yearly']]) {
        if (href) links.push(el('a', {class: 'pro-buy' + (plan.highlight ? ' primary' : ''), href, target: '_blank', rel: 'noopener', text: label}));
      }
      if (!links.length) links.push(el('span', {class: 'pro-soon', text: 'Coming soon'}));
    }
    return el('article', {class: 'pro-plan' + (plan.highlight ? ' highlight' : ''), 'data-plan': plan.id},
      el('h3', {text: plan.name}),
      el('p', {class: 'pro-price'}, el('strong', {text: plan.price}), ' ' + plan.cadence),
      el('ul', {}, ...plan.features.map(feature => el('li', {text: feature}))),
      ...links);
  });
  const keyInput = el('textarea', {id: 'pro-license', rows: '2', placeholder: 'PSP1.…', spellcheck: 'false', autocomplete: 'off'});
  const keyMessage = el('p', {id: 'pro-license-message', role: 'status'});
  const activate = button('Activate', async () => {
    try {
      license = await verifyLicense(keyInput.value, config.licensePublicKey);
      write(LICENSE_KEY, keyInput.value.trim());
      keyInput.value = '';
      keyMessage.textContent = 'Pro is active' + (license.exp ? ' until ' + license.exp.slice(0, 10) : '') + '. Thank you!';
      renderPlanState();
    } catch (error) {
      keyMessage.textContent = error.message;
    }
  }, {class: 'primary'});
  const deactivate = button('Remove licence from this device', () => {
    localStorage.removeItem(LICENSE_KEY);
    license = null;
    keyMessage.textContent = 'Licence removed from this device.';
    renderPlanState();
  }, {id: 'pro-deactivate'});
  dialog = el('dialog', {id: 'pro-dialog', 'aria-labelledby': 'pro-dialog-title'},
    el('div', {class: 'modal-head'},
      el('h2', {id: 'pro-dialog-title', text: 'Upgrade to PDF Studio Pro'}),
      button('Close', () => dialog.close(), {class: 'pro-close', 'aria-label': 'Close'})),
    el('div', {class: 'modal-body'},
      el('p', {id: 'pro-dialog-reason'}),
      el('div', {class: 'pro-plans'}, ...cards),
      el('h3', {class: 'pro-license-title', text: 'Already bought Pro?'}),
      el('label', {for: 'pro-license', text: 'Licence key'}),
      keyInput,
      el('div', {class: 'modal-actions'}, deactivate, activate),
      keyMessage,
      config.supportEmail ? el('p', {class: 'pro-hint'}, 'Questions? ', el('a', {href: 'mailto:' + config.supportEmail, text: config.supportEmail})) : null));
  app.append(dialog);
}

function openPlans(reason = '') {
  dialog.querySelector('#pro-dialog-reason').textContent = reason;
  dialog.querySelector('#pro-dialog-reason').hidden = !reason;
  dialog.querySelector('#pro-license-message').textContent = '';
  dialog.showModal();
}

let upgrade;

function renderPlanState() {
  const note = document.getElementById('pro-plan-note');
  const deactivate = document.getElementById('pro-deactivate');
  if (deactivate) deactivate.hidden = !license;
  if (license) {
    const name = {pro: 'Pro', lifetime: 'Lifetime', team: 'Teams'}[license.plan];
    upgrade.textContent = name;
    upgrade.classList.add('active');
    if (note) note.textContent = name + ' plan active on this device.';
    return;
  }
  const used = read(USAGE_KEY);
  const remaining = Math.max(0, config.trialUsesPerDay - (used?.day === today() ? used.count : 0));
  upgrade.textContent = 'Go Pro';
  upgrade.classList.remove('active');
  if (note) note.textContent = remaining + ' free Pro ' + (remaining === 1 ? 'use' : 'uses') + ' left today.';
}

function buildUpgradeButton() {
  upgrade = button('Go Pro', () => openPlans(), {id: 'pro-upgrade', class: 'pro-upgrade'});
  const theme = document.getElementById('theme');
  theme.before(upgrade);
}

buildPanel();
buildDialog();
buildUpgradeButton();
renderPlanState();
void restoreLicense();
