// Pure logic for signature requests, shared by the edge functions and the Node tests.
// No Deno or npm imports here: pdf-lib is passed in by the caller.

export const LIMITS = Object.freeze({
  pdfBytes: 25 * 1024 * 1024,
  signers: 10,
  fields: 200,
  title: 200,
  message: 2000,
  name: 120,
  text: 500,
  signatureBytes: 300 * 1024,
});

export const FIELD_KINDS = ['signature', 'initials', 'date', 'name', 'text', 'checkbox'];
const EMAIL = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]{2,}$/;

export class RequestError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const fail = message => { throw new RequestError(message); };
const clean = value => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();

export function isEmail(value) {
  return typeof value === 'string' && value.length <= 254 && EMAIL.test(value);
}

/**
 * Checks what the sender asked for against the PDF's pages ([{x, y, width, height}] media boxes in points),
 * and returns a cleaned copy. Throws RequestError with a message the sender can act on.
 */
export function validateRequest(meta, pageSizes) {
  if (!meta || typeof meta !== 'object') fail('The request is missing its details.');
  const title = clean(meta.title).slice(0, LIMITS.title) || 'Document';
  const message = String(meta.message ?? '').trim().slice(0, LIMITS.message);
  const senderName = clean(meta.senderName).slice(0, LIMITS.name);
  const signers = Array.isArray(meta.signers) ? meta.signers : [];
  if (!signers.length) fail('Add at least one person to sign.');
  if (signers.length > LIMITS.signers) fail('You can ask up to ' + LIMITS.signers + ' people to sign one document.');
  const seen = new Set();
  const cleanSigners = signers.map((signer, index) => {
    const name = clean(signer?.name).slice(0, LIMITS.name);
    const email = clean(signer?.email).toLowerCase();
    if (!name) fail('Signer ' + (index + 1) + ' needs a name.');
    if (!isEmail(email)) fail('Check the email address for ' + name + '.');
    if (seen.has(email)) fail(email + ' is listed twice.');
    seen.add(email);
    return {name, email};
  });

  const fields = Array.isArray(meta.fields) ? meta.fields : [];
  if (fields.length > LIMITS.fields) fail('A document can have up to ' + LIMITS.fields + ' fields.');
  const cleanFields = fields.map((field, index) => {
    const signer = Number(field?.signer);
    if (!Number.isInteger(signer) || signer < 0 || signer >= cleanSigners.length) fail('Field ' + (index + 1) + ' is not assigned to a signer.');
    if (!FIELD_KINDS.includes(field?.kind)) fail('Field ' + (index + 1) + ' has an unknown type.');
    const page = Number(field.page);
    if (!Number.isInteger(page) || page < 0 || page >= pageSizes.length) fail('Field ' + (index + 1) + ' is on a page that does not exist.');
    const media = pageSizes[page];
    const box = ['x', 'y', 'width', 'height'].map(key => Number(field[key]));
    if (box.some(value => !Number.isFinite(value))) fail('Field ' + (index + 1) + ' has no position.');
    let [x, y, width, height] = box;
    if (width < 4 || height < 4) fail('Field ' + (index + 1) + ' is too small.');
    const right = media.x + media.width;
    const top = media.y + media.height;
    x = Math.min(Math.max(x, media.x), right - 4);
    y = Math.min(Math.max(y, media.y), top - 4);
    width = Math.min(width, right - x);
    height = Math.min(height, top - y);
    return {
      signer, kind: field.kind, page, x, y, width, height,
      required: field.kind === 'checkbox' ? Boolean(field.required) : field.required !== false,
      label: clean(field.label).slice(0, 80),
    };
  });
  cleanSigners.forEach((signer, index) => {
    if (!cleanFields.some(field => field.signer === index && field.kind === 'signature')) {
      fail('Place a signature field for ' + signer.name + '.');
    }
  });
  return {title, message, senderName, ordered: meta.ordered !== false, signers: cleanSigners, fields: cleanFields};
}

/** Recipients to email now: the first unsigned one in order, or everyone still waiting. */
export function recipientsToNotify(recipients, ordered) {
  const sorted = [...recipients].sort((a, b) => a.order_index - b.order_index);
  if (!ordered) return sorted.filter(recipient => recipient.status === 'waiting');
  const next = sorted.find(recipient => recipient.status !== 'signed');
  return next && next.status === 'waiting' ? [next] : [];
}

export function allSigned(recipients) {
  return recipients.length > 0 && recipients.every(recipient => recipient.status === 'signed');
}

export function base64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function newToken() {
  return base64Url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function sha256Hex(data) {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...digest].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export function isToken(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{40,64}$/.test(value);
}

export function decodeDataUrl(value) {
  const match = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(value || '');
  if (!match) return null;
  const binary = atob(match[1]);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  const png = bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  return png ? bytes : null;
}

export function formatDate(date) {
  return new Date(date).toLocaleDateString('en-GB', {day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'});
}

export function formatTimestamp(date) {
  return new Date(date).toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC');
}

/**
 * Checks a signer's values for their own fields and returns {fieldId: value} to store.
 * Dates and names come from the server, so a signer cannot back-date or sign as someone else.
 */
export function validateValues(fields, values, recipient, now = new Date()) {
  const result = {};
  for (const field of fields) {
    const raw = values?.[field.id];
    let value = null;
    if (field.kind === 'signature' || field.kind === 'initials') {
      if (raw != null && raw !== '') {
        if (typeof raw !== 'string' || raw.length > LIMITS.signatureBytes * 1.4) fail('That signature is too large. Draw it again.');
        if (!decodeDataUrl(raw)) fail('That signature could not be read. Draw it again.');
        value = raw;
      }
    } else if (field.kind === 'date') {
      value = formatDate(now);
    } else if (field.kind === 'name') {
      value = recipient.name;
    } else if (field.kind === 'checkbox') {
      value = raw === true || raw === 'true' ? 'true' : null;
    } else {
      const text = clean(raw).slice(0, LIMITS.text);
      value = text || null;
    }
    if (field.required && value == null) fail('Fill in every required field before you finish.');
    result[field.id] = value;
  }
  return result;
}

// ---- Completed PDF -------------------------------------------------------

function fitText(font, text, width, height) {
  let size = Math.min(14, height * 0.7);
  while (size > 5 && font.widthOfTextAtSize(text, size) > width - 4) size -= 0.5;
  return size;
}

function wrap(font, text, size, width) {
  const lines = [];
  for (const paragraph of String(text).split('\n')) {
    let line = '';
    for (const word of paragraph.split(' ')) {
      const next = line ? line + ' ' + word : word;
      if (font.widthOfTextAtSize(next, size) <= width || !line) line = next;
      else { lines.push(line); line = word; }
    }
    lines.push(line);
  }
  return lines;
}

// pdf-lib's standard fonts only cover WinAnsi; swap anything else for '?' rather than fail.
export function winAnsi(text) {
  return String(text ?? '').replace(/[^\x20-\x7e\u00a0-\u00ff\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026\u20ac]/g, '?');
}

/**
 * Draws every signer's values onto the original PDF and appends a certificate of completion.
 * envelope: {id, title, owner_email, sender_name, original_sha256, created_at, completed_at}
 * recipients: [{id, name, email, order_index, signed_at, signed_ip, viewed_at}]
 * fields: [{recipient_id, kind, page, x, y, width, height, value}]
 * events: [{kind, recipient_id, at, ip}]
 */
export async function buildCompletedPdf(PDFLib, originalBytes, {envelope, recipients, fields, events}) {
  const {PDFDocument, StandardFonts, rgb} = PDFLib;
  const pdf = await PDFDocument.load(originalBytes, {updateMetadata: false});
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const pages = pdf.getPages();
  const ink = rgb(0.07, 0.09, 0.2);

  for (const field of fields) {
    if (field.value == null) continue;
    const page = pages[field.page];
    if (!page) continue;
    const {x, y, width, height} = field;
    if (field.kind === 'signature' || field.kind === 'initials') {
      const png = decodeDataUrl(field.value);
      if (!png) continue;
      const image = await pdf.embedPng(png);
      const scale = Math.min(width / image.width, height / image.height);
      const drawWidth = image.width * scale;
      const drawHeight = image.height * scale;
      page.drawImage(image, {x: x + (width - drawWidth) / 2, y: y + (height - drawHeight) / 2, width: drawWidth, height: drawHeight});
    } else if (field.kind === 'checkbox') {
      const size = Math.min(width, height);
      const left = x + (width - size) / 2;
      const bottom = y + (height - size) / 2;
      page.drawLine({start: {x: left + size * 0.18, y: bottom + size * 0.5}, end: {x: left + size * 0.42, y: bottom + size * 0.24}, thickness: Math.max(1, size * 0.12), color: ink});
      page.drawLine({start: {x: left + size * 0.42, y: bottom + size * 0.24}, end: {x: left + size * 0.84, y: bottom + size * 0.8}, thickness: Math.max(1, size * 0.12), color: ink});
    } else {
      const text = winAnsi(field.value);
      const size = fitText(font, text, width, height);
      page.drawText(text, {x: x + 2, y: y + (height - size) / 2 + size * 0.22, size, font, color: ink});
    }
  }

  // Certificate of completion.
  const [width, height] = [595.28, 841.89];
  const margin = 56;
  let page = pdf.addPage([width, height]);
  let cursor = height - margin;
  const line = (text, {size = 10, face = font, color = ink, gap = 4, indent = 0} = {}) => {
    for (const part of wrap(face, winAnsi(text), size, width - margin * 2 - indent)) {
      if (cursor < margin + size) {
        page = pdf.addPage([width, height]);
        cursor = height - margin;
      }
      page.drawText(part, {x: margin + indent, y: cursor - size, size, font: face, color});
      cursor -= size + gap;
    }
  };
  const muted = rgb(0.38, 0.4, 0.5);
  const rule = () => {
    cursor -= 6;
    page.drawLine({start: {x: margin, y: cursor}, end: {x: width - margin, y: cursor}, thickness: 0.6, color: rgb(0.85, 0.86, 0.9)});
    cursor -= 14;
  };

  line('Certificate of completion', {size: 20, face: bold, gap: 10});
  line('Every signer below completed this document through PDF Studio Pro.', {color: muted, gap: 14});
  line('Document', {size: 11, face: bold});
  line(envelope.title, {gap: 6});
  line('Envelope ID: ' + envelope.id, {size: 9, color: muted});
  line('Original file SHA-256: ' + envelope.original_sha256, {size: 9, color: muted});
  line('Sent by ' + (envelope.sender_name ? envelope.sender_name + ' <' + envelope.owner_email + '>' : envelope.owner_email) + ' on ' + formatTimestamp(envelope.created_at), {size: 9, color: muted});
  line('Completed ' + formatTimestamp(envelope.completed_at || new Date()), {size: 9, color: muted});
  rule();

  line('Signers', {size: 11, face: bold, gap: 8});
  for (const recipient of [...recipients].sort((a, b) => a.order_index - b.order_index)) {
    line(recipient.name + ' <' + recipient.email + '>', {face: bold});
    if (recipient.viewed_at) line('Opened ' + formatTimestamp(recipient.viewed_at), {size: 9, color: muted, indent: 12});
    line('Signed ' + formatTimestamp(recipient.signed_at) + (recipient.signed_ip ? ' from IP ' + recipient.signed_ip : ''), {size: 9, color: muted, indent: 12});
    const signature = fields.find(field => field.recipient_id === recipient.id && field.kind === 'signature' && field.value);
    const png = signature && decodeDataUrl(signature.value);
    if (png) {
      const image = await pdf.embedPng(png);
      const scale = Math.min(160 / image.width, 40 / image.height);
      if (cursor < margin + 50) { page = pdf.addPage([width, height]); cursor = height - margin; }
      page.drawImage(image, {x: margin + 12, y: cursor - image.height * scale - 2, width: image.width * scale, height: image.height * scale});
      cursor -= image.height * scale + 10;
    }
    cursor -= 6;
  }
  rule();

  line('Activity', {size: 11, face: bold, gap: 8});
  const names = new Map(recipients.map(recipient => [recipient.id, recipient.name]));
  const verbs = {created: 'Created', sent: 'Sent to', viewed: 'Opened by', signed: 'Signed by', declined: 'Declined by', reminded: 'Reminder sent to', completed: 'Completed', voided: 'Cancelled'};
  for (const event of events) {
    const who = event.recipient_id ? ' ' + (names.get(event.recipient_id) || '') : '';
    line(formatTimestamp(event.at) + '   ' + (verbs[event.kind] || event.kind) + who + (event.ip ? ' (IP ' + event.ip + ')' : ''), {size: 9});
  }

  pdf.setTitle(envelope.title + ' (completed)');
  pdf.setProducer('PDF Studio Pro');
  pdf.setModificationDate(new Date(envelope.completed_at || Date.now()));
  return pdf.save();
}

// ---- Emails ---------------------------------------------------------------

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[char]));
}

function layout(heading, paragraphs, button) {
  const body = paragraphs.map(text => '<p style="margin:0 0 14px;color:#3b3f55;font-size:15px;line-height:1.5">' + text + '</p>').join('');
  const cta = button
    ? '<p style="margin:22px 0"><a href="' + escapeHtml(button.href) + '" style="background:#5b4be6;color:#fff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:600;display:inline-block">' + escapeHtml(button.label) + '</a></p>'
    : '';
  return '<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:520px;margin:0 auto;padding:24px">'
    + '<h1 style="font-size:20px;color:#14162b;margin:0 0 16px">' + escapeHtml(heading) + '</h1>' + body + cta
    + '<p style="color:#8a8ea3;font-size:12px;margin-top:28px">Sent with PDF Studio Pro. If you were not expecting this, you can ignore it.</p></div>';
}

const senderLabel = envelope => envelope.sender_name || envelope.owner_email;

export function inviteEmail(envelope, recipient, link, {reminder = false} = {}) {
  const who = senderLabel(envelope);
  const subject = (reminder ? 'Reminder: ' : '') + who + ' asked you to sign “' + envelope.title + '”';
  const paragraphs = [
    'Hi ' + escapeHtml(recipient.name) + ',',
    escapeHtml(who) + ' (' + escapeHtml(envelope.owner_email) + ') asked you to review and sign <strong>' + escapeHtml(envelope.title) + '</strong>.',
  ];
  if (envelope.message) paragraphs.push('“' + escapeHtml(envelope.message).replace(/\n/g, '<br>') + '”');
  paragraphs.push('It takes about a minute, and you do not need an account.' + (reminder ? ' This link replaces any earlier one.' : ''));
  const text = [`Hi ${recipient.name},`, `${who} (${envelope.owner_email}) asked you to sign "${envelope.title}".`, envelope.message, `Review and sign: ${link}`].filter(Boolean).join('\n\n');
  return {subject, html: layout('Please sign “' + envelope.title + '”', paragraphs, {href: link, label: 'Review and sign'}), text, replyTo: envelope.owner_email};
}

export function completedEmail(envelope, name, link) {
  const subject = 'Completed: “' + envelope.title + '”';
  const paragraphs = [
    'Hi ' + escapeHtml(name) + ',',
    'Everyone has signed <strong>' + escapeHtml(envelope.title) + '</strong>. The completed PDF, with a certificate of completion on its last page, is attached.',
  ];
  const text = `Everyone has signed "${envelope.title}". The completed PDF is attached.` + (link ? `\n\nDownload: ${link}` : '');
  return {subject, html: layout('All signed', paragraphs, link ? {href: link, label: 'Download the PDF'} : null), text};
}

export function declinedEmail(envelope, recipient, reason) {
  const subject = recipient.name + ' declined to sign “' + envelope.title + '”';
  const paragraphs = [escapeHtml(recipient.name) + ' (' + escapeHtml(recipient.email) + ') declined to sign <strong>' + escapeHtml(envelope.title) + '</strong>.'];
  if (reason) paragraphs.push('Their reason: “' + escapeHtml(reason) + '”');
  paragraphs.push('Nobody else will be asked to sign this copy. You can send a new request from PDF Studio Pro.');
  return {subject, html: layout('Signature declined', paragraphs), text: `${recipient.name} declined to sign "${envelope.title}".` + (reason ? `\nReason: ${reason}` : '')};
}

export function signedNoticeEmail(envelope, recipient, remaining) {
  const subject = recipient.name + ' signed “' + envelope.title + '”';
  const paragraphs = [escapeHtml(recipient.name) + ' signed <strong>' + escapeHtml(envelope.title) + '</strong>.', remaining === 1 ? 'One more person still needs to sign.' : remaining + ' more people still need to sign.'];
  return {subject, html: layout('New signature', paragraphs), text: `${recipient.name} signed "${envelope.title}". ${remaining} still to sign.`};
}

export function signingLink(siteUrl, token) {
  return String(siteUrl || '').replace(/\/+$/, '') + '/sign.html#t=' + token;
}
