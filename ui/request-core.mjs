// Pure helpers for signature requests in the app: default fields, sizes and status text.

export const SIGNER_COLORS = ['#5b4be6', '#0f8b6c', '#d9480f', '#c2255c', '#1971c2', '#8f5b00', '#5c940d', '#9c36b5', '#0b7285', '#495057'];

export const FIELD_TYPES = [
  {kind: 'signature', label: 'Signature', width: 180, height: 44},
  {kind: 'initials', label: 'Initials', width: 70, height: 36},
  {kind: 'date', label: 'Date signed', width: 110, height: 22},
  {kind: 'name', label: 'Full name', width: 160, height: 22},
  {kind: 'text', label: 'Text', width: 160, height: 22},
  {kind: 'checkbox', label: 'Checkbox', width: 16, height: 16},
];

export const fieldType = kind => FIELD_TYPES.find(type => type.kind === kind) || FIELD_TYPES[0];

/**
 * A signature with the date beside it for every signer, stacked up from the bottom of the last page,
 * so most senders can press Send without placing anything. box: the page's {x, y, width, height}.
 */
export function defaultFields(signerCount, lastPage, box) {
  const fields = [];
  const margin = Math.min(72, box.width * 0.1, box.height * 0.1);
  const rowHeight = 58;
  const perColumn = Math.max(1, Math.floor((box.height * 0.5) / rowHeight));
  const columns = signerCount > perColumn ? 2 : 1;
  const columnWidth = (box.width - margin * 2) / columns;
  const signatureWidth = Math.min(180, columnWidth * 0.6);
  const dateWidth = Math.min(110, columnWidth - signatureWidth - 12);
  for (let signer = 0; signer < signerCount; signer++) {
    const column = Math.floor(signer / perColumn) % columns;
    const row = signer % perColumn;
    const x = box.x + margin + column * columnWidth;
    const y = box.y + margin + row * rowHeight;
    fields.push({signer, kind: 'signature', page: lastPage, x, y, width: signatureWidth, height: 40});
    fields.push({signer, kind: 'date', page: lastPage, x: x + signatureWidth + 12, y, width: dateWidth, height: 18});
  }
  return fields;
}

/** Keeps a field inside its page box after a move or resize. */
export function clampField(field, box) {
  const width = Math.max(8, Math.min(field.width, box.width));
  const height = Math.max(8, Math.min(field.height, box.height));
  return {
    ...field, width, height,
    x: Math.min(Math.max(field.x, box.x), box.x + box.width - width),
    y: Math.min(Math.max(field.y, box.y), box.y + box.height - height),
  };
}

/** Fixes the field list after signer `removed` is deleted: drops theirs, renumbers the rest. */
export function removeSignerFields(fields, removed) {
  return fields.filter(field => field.signer !== removed)
    .map(field => field.signer > removed ? {...field, signer: field.signer - 1} : field);
}

/** Swaps two signers' fields when the sender reorders them. */
export function swapSignerFields(fields, a, b) {
  return fields.map(field => field.signer === a ? {...field, signer: b} : field.signer === b ? {...field, signer: a} : field);
}

export function missingSignatures(signers, fields) {
  return signers.filter((_, index) => !fields.some(field => field.signer === index && field.kind === 'signature'));
}

export const EMAIL_PATTERN = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]{2,}$/;

/** First problem with the signer list, or null. */
export function signerProblem(signers) {
  if (!signers.length) return 'Add at least one person to sign.';
  const seen = new Set();
  for (const [index, signer] of signers.entries()) {
    const name = signer.name.trim();
    const email = signer.email.trim().toLowerCase();
    if (!name) return 'Signer ' + (index + 1) + ' needs a name.';
    if (!EMAIL_PATTERN.test(email)) return 'Check the email address for ' + name + '.';
    if (seen.has(email)) return email + ' is listed twice.';
    seen.add(email);
  }
  return null;
}

/** One line about where a request stands, for the tracker. */
export function envelopeSummary(envelope) {
  const recipients = envelope.recipients || [];
  const signed = recipients.filter(recipient => recipient.status === 'signed').length;
  switch (envelope.status) {
    case 'completed': return {tone: 'done', label: 'Completed', detail: 'Everyone signed'};
    case 'declined': {
      const who = recipients.find(recipient => recipient.status === 'declined');
      return {tone: 'stopped', label: 'Declined', detail: (who ? who.name : 'A signer') + ' declined'};
    }
    case 'voided': return {tone: 'stopped', label: 'Cancelled', detail: 'You cancelled this request'};
    case 'expired': return {tone: 'stopped', label: 'Expired', detail: signed + ' of ' + recipients.length + ' signed'};
    default: {
      const waiting = recipients.filter(recipient => recipient.status === 'sent' || recipient.status === 'viewed');
      const names = waiting.map(recipient => recipient.name.split(' ')[0]).join(', ');
      const opened = waiting.some(recipient => recipient.status === 'viewed');
      return {tone: 'waiting', label: signed + ' of ' + recipients.length + ' signed', detail: names ? 'Waiting on ' + names + (opened ? ' (opened)' : '') : 'Waiting'};
    }
  }
}

export function initialsOf(name) {
  return name.trim().split(/\s+/).filter(Boolean).map(part => part[0].toUpperCase()).slice(0, 3).join('');
}

/** Crops transparent margins from RGBA pixels. Returns {x, y, width, height} or null when empty. */
export function inkBounds(pixels, width, height, padding = 4) {
  let left = width, right = -1, top = height, bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (pixels[(y * width + x) * 4 + 3] > 16) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
  }
  if (right < 0) return null;
  left = Math.max(0, left - padding);
  top = Math.max(0, top - padding);
  right = Math.min(width - 1, right + padding);
  bottom = Math.min(height - 1, bottom + padding);
  return {x: left, y: top, width: right - left + 1, height: bottom - top + 1};
}
