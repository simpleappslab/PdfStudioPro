// Pure helpers for PDF Studio Pro features. No DOM access, so Node tests can import this file.

export const TRIAL_USES_PER_DAY = 3;
const LICENSE_PREFIX = 'PSP1.';
const PLANS = new Set(['pro', 'lifetime', 'team']);

/** Replace {page}, {total}, {bates}, {date} and {file} in a header/footer template. */
export function fillTemplate(template, values) {
  return template.replace(/\{(page|total|bates|date|file)\}/g, (_, key) => String(values[key] ?? ''));
}

/** Bates label such as ACME-000042. */
export function batesLabel(prefix, number, digits = 6) {
  if (!Number.isInteger(number) || number < 0) throw Error('Bates numbers must be whole numbers.');
  const width = Math.min(Math.max(Number(digits) || 6, 1), 12);
  return prefix + String(number).padStart(width, '0');
}

/**
 * Convert a point measured from the bottom left of the page as displayed
 * (after /Rotate) into PDF user space, so stamps stay upright on rotated pages.
 */
export function toPagePoint(rotation, box, vx, vy) {
  const {x = 0, y = 0, width: w, height: h} = box;
  switch (((rotation % 360) + 360) % 360) {
    case 90: return {x: x + w - vy, y: y + vx};
    case 180: return {x: x + w - vx, y: y + h - vy};
    case 270: return {x: x + vy, y: y + h - vx};
    default: return {x: x + vx, y: y + vy};
  }
}

/** Size of the page as the reader sees it. */
export function displaySize(rotation, box) {
  const turned = ((rotation % 360) + 360) % 360;
  return turned === 90 || turned === 270 ? {width: box.height, height: box.width} : {width: box.width, height: box.height};
}

/** Visual (bottom-left based) origin for text of the given width in one of nine positions. */
export function anchor(position, page, textWidth, size, margin = 28) {
  const [vertical, horizontal] = position.split('-');
  const x = horizontal === 'left' ? margin
    : horizontal === 'right' ? page.width - margin - textWidth
    : (page.width - textWidth) / 2;
  const y = vertical === 'top' ? page.height - margin - size : margin;
  return {x: Math.max(0, x), y: Math.max(0, y)};
}

/** Shrink a box by equal margins, refusing to crop a page away entirely. */
export function cropBox(box, margin) {
  if (!(margin >= 0)) throw Error('Enter a margin of 0 points or more.');
  if (margin * 2 >= Math.min(box.width, box.height) - 36) throw Error('That margin would crop away most of the page.');
  return {x: box.x + margin, y: box.y + margin, width: box.width - margin * 2, height: box.height - margin * 2};
}

/**
 * Group PDF.js text items into paragraphs of lines.
 * Items carry {str, transform: [a, b, c, d, e, f], width, height}.
 */
export function paragraphsFromItems(items) {
  const runs = items
    .filter(item => item.str && item.str.trim())
    .map(item => ({
      text: item.str,
      x: item.transform[4],
      y: item.transform[5],
      width: item.width || 0,
      size: Math.round(Math.hypot(item.transform[2], item.transform[3]) || item.height || 11),
    }));
  runs.sort((a, b) => b.y - a.y || a.x - b.x);
  const lines = [];
  for (const run of runs) {
    const line = lines.at(-1);
    if (line && Math.abs(line.y - run.y) <= Math.max(2, run.size * .4)) line.runs.push(run);
    else lines.push({y: run.y, size: run.size, runs: [run]});
  }
  const paragraphs = [];
  let previous = null;
  for (const line of lines) {
    line.runs.sort((a, b) => a.x - b.x);
    let text = '';
    let end = null;
    for (const run of line.runs) {
      if (end !== null && run.x - end > run.size * .15 && !text.endsWith(' ') && !run.text.startsWith(' ')) text += ' ';
      text += run.text;
      end = run.x + run.width;
    }
    text = text.replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const size = Math.max(...line.runs.map(run => run.size));
    const gap = previous ? previous.y - line.y : 0;
    const joins = previous && previous.size === size && gap > 0 && gap < size * 1.8 && !/[.:!?]$/.test(previous.text);
    if (joins) {
      const paragraph = paragraphs.at(-1);
      paragraph.text = paragraph.text.endsWith('-') ? paragraph.text.slice(0, -1) + text : paragraph.text + ' ' + text;
    } else {
      paragraphs.push({text, size});
    }
    previous = {y: line.y, size, text};
  }
  return paragraphs;
}

const xmlEscape = text => text
  .replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd]/gu, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Build a minimal Word document from pages of paragraphs. zipSync and strToU8 come from fflate. */
export function buildDocx(pages, {zipSync, strToU8}, title = 'Converted PDF') {
  const body = pages.map((paragraphs, index) => {
    const blocks = paragraphs.map(({text, size}) => {
      const halfPoints = Math.min(Math.max(Math.round(size * 2), 12), 96);
      const bold = size >= 15 ? '<w:b/>' : '';
      return `<w:p><w:r><w:rPr>${bold}<w:sz w:val="${halfPoints}"/></w:rPr><w:t xml:space="preserve">${xmlEscape(text)}</w:t></w:r></w:p>`;
    }).join('');
    const pageBreak = index < pages.length - 1 ? '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' : '';
    return blocks + pageBreak;
  }).join('');
  const files = {
    '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>',
    '_rels/.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>',
    'docProps/core.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${xmlEscape(title)}</dc:title><dc:creator>PDF Studio Pro</dc:creator></cp:coreProperties>`,
    'word/document.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`,
  };
  return zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)])), {level: 6});
}

/** Rows of cells for spreadsheet export: one row per text line, cells split on wide gaps. */
export function rowsFromItems(items) {
  const runs = items.filter(item => item.str && item.str.trim()).map(item => ({
    text: item.str.trim(), x: item.transform[4], y: item.transform[5], width: item.width || 0,
    size: Math.hypot(item.transform[2], item.transform[3]) || item.height || 11,
  }));
  runs.sort((a, b) => b.y - a.y || a.x - b.x);
  const lines = [];
  for (const run of runs) {
    const line = lines.at(-1);
    if (line && Math.abs(line[0].y - run.y) <= Math.max(2, run.size * .4)) line.push(run);
    else lines.push([run]);
  }
  return lines.map(line => {
    line.sort((a, b) => a.x - b.x);
    const cells = [];
    let end = null;
    for (const run of line) {
      if (end === null || run.x - end > run.size * 1.2) cells.push(run.text);
      else cells[cells.length - 1] += (run.x - end > run.size * .15 ? ' ' : '') + run.text;
      end = run.x + run.width;
    }
    return cells;
  });
}

/** RFC 4180 CSV with a BOM so Excel opens UTF-8 correctly. */
export function toCsv(rows) {
  // Prefix formula-like text so spreadsheets do not execute it, but keep signed numbers.
  const formula = value => /^[=+\-@\t\r]/.test(value) && !/^[-+]?\d[\d,.]*%?$/.test(value);
  const cell = value => /[",\r\n]/.test(value) || formula(value)
    ? '"' + (formula(value) ? "'" : '') + value.replace(/"/g, '""') + '"'
    : value;
  return '\ufeff' + rows.map(row => row.map(cell).join(',')).join('\r\n') + '\r\n';
}

// ---- Licensing ----------------------------------------------------------

const b64urlToBytes = text => {
  const base64 = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - text.length % 4) % 4);
  return Uint8Array.from(atob(base64), char => char.charCodeAt(0));
};
export const bytesToB64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/**
 * Verify an offline licence key: PSP1.<base64url JSON payload>.<base64url Ed25519 signature>.
 * Returns the payload when valid, otherwise throws with a message for the customer.
 */
export async function verifyLicense(token, publicKeyB64url, now = new Date(), subtle = globalThis.crypto.subtle) {
  if (!publicKeyB64url) throw Error('Licence activation is not configured for this build yet.');
  const clean = String(token || '').trim();
  if (!clean.startsWith(LICENSE_PREFIX)) throw Error('That does not look like a PDF Studio Pro licence key.');
  const [payloadPart, signaturePart, extra] = clean.slice(LICENSE_PREFIX.length).split('.');
  if (!payloadPart || !signaturePart || extra !== undefined) throw Error('That licence key is incomplete.');
  let key;
  try {
    key = await subtle.importKey('raw', b64urlToBytes(publicKeyB64url), {name: 'Ed25519'}, false, ['verify']);
  } catch {
    throw Error('This browser cannot verify licence keys. Update it and try again.');
  }
  let valid = false;
  try {
    valid = await subtle.verify({name: 'Ed25519'}, key, b64urlToBytes(signaturePart), new TextEncoder().encode(payloadPart));
  } catch {
    valid = false;
  }
  if (!valid) throw Error('That licence key is not valid.');
  const payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(payloadPart)));
  if (!PLANS.has(payload.plan)) throw Error('That licence key is for an unknown plan.');
  if (payload.exp && new Date(payload.exp) < now) throw Error('That licence expired on ' + payload.exp.slice(0, 10) + '. Renew to keep Pro.');
  return payload;
}

/** Free uses left today, without spending one. */
export function trialLeft(usage, today, limit = TRIAL_USES_PER_DAY) {
  return Math.max(0, limit - (usage?.day === today ? usage.count : 0));
}

/** Daily free trial of Pro tools. Returns the new usage record and whether this use is allowed. */
export function consumeTrial(usage, today, limit = TRIAL_USES_PER_DAY) {
  const count = usage?.day === today ? usage.count : 0;
  if (count >= limit) return {allowed: false, usage: {day: today, count}, remaining: 0};
  return {allowed: true, usage: {day: today, count: count + 1}, remaining: limit - count - 1};
}
