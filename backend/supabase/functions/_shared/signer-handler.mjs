// "signer" function: someone with a link from an email opens, signs, declines or downloads.
// No account: the random token in the link is the credential, and only its SHA-256 is stored.
import {
  RequestError, isToken, sha256Hex, validateValues, recipientsToNotify, allSigned, buildCompletedPdf,
  completedEmail, declinedEmail, signedNoticeEmail,
} from './core.mjs';
import {serve, json, settings, database, storage, sendEmail, eq, clientIp, userAgent} from './platform.mjs';
import {notify} from './envelope-handler.mjs';

const ATTACH_LIMIT = 10 * 1024 * 1024;

async function load(context, token) {
  if (!isToken(token)) throw new RequestError('This signing link is not valid. Open it from the email again.', 404);
  const {db} = context;
  const [recipient] = await db.select('recipients', 'token_hash=' + eq(await sha256Hex(token)) + '&select=*,envelope:envelopes(*)');
  if (!recipient) throw new RequestError('This signing link is no longer valid. A newer email may have replaced it.', 404);
  const envelope = recipient.envelope;
  delete recipient.envelope;
  if (envelope.status === 'sent' && Date.parse(envelope.expires_at) < Date.now()) {
    envelope.status = 'expired';
    await db.update('envelopes', 'id=' + eq(envelope.id) + '&status=eq.sent', {status: 'expired'});
  }
  return {recipient, envelope};
}

function publicEnvelope(envelope) {
  return {title: envelope.title, message: envelope.message, sender: envelope.sender_name || envelope.owner_email, senderEmail: envelope.owner_email, pages: envelope.original_pages};
}

function closedState(envelope, recipient) {
  if (envelope.status === 'completed') return {state: 'completed'};
  if (recipient.status === 'signed') return {state: 'signed'};
  if (recipient.status === 'declined' || envelope.status === 'declined') return {state: 'declined'};
  if (envelope.status === 'voided') return {state: 'cancelled'};
  if (envelope.status === 'expired') return {state: 'expired'};
  if (recipient.status === 'waiting') return {state: 'waiting'};
  return null;
}

async function open(context, request, token) {
  const {db, files} = context;
  const {recipient, envelope} = await load(context, token);
  const closed = closedState(envelope, recipient);
  if (closed) return json({...closed, envelope: publicEnvelope(envelope), recipient: {name: recipient.name}});
  if (recipient.status === 'sent') {
    const now = new Date().toISOString();
    await db.update('recipients', 'id=' + eq(recipient.id) + '&status=eq.sent', {status: 'viewed', viewed_at: now});
    await db.insert('events', {envelope_id: envelope.id, recipient_id: recipient.id, kind: 'viewed', ip: clientIp(request), user_agent: userAgent(request)});
  }
  const fields = await db.select('fields', 'recipient_id=' + eq(recipient.id) + '&order=page.asc,y.desc,x.asc&select=id,kind,page,x,y,width,height,required,label');
  return json({
    state: 'ready',
    envelope: publicEnvelope(envelope),
    recipient: {name: recipient.name, email: recipient.email},
    fields,
    pdfUrl: await files.signedUrl(envelope.original_path, 900),
  });
}

async function finish(context, envelope) {
  const {db, files, config, PDFLib} = context;
  // Claim completion first so two last signatures at once cannot both build the PDF.
  const completedAt = new Date().toISOString();
  const claimed = await db.update('envelopes', 'id=' + eq(envelope.id) + '&status=eq.sent', {status: 'completed', completed_at: completedAt});
  if (!claimed.length) return;
  try {
    const [recipients, fields, events, original] = await Promise.all([
      db.select('recipients', 'envelope_id=' + eq(envelope.id) + '&order=order_index.asc'),
      db.select('fields', 'envelope_id=' + eq(envelope.id)),
      db.select('events', 'envelope_id=' + eq(envelope.id) + '&order=at.asc'),
      files.download(envelope.original_path),
    ]);
    events.push({kind: 'completed', at: completedAt});
    const bytes = await buildCompletedPdf(PDFLib, original, {envelope: {...envelope, completed_at: completedAt}, recipients, fields, events});
    const finalPath = envelope.original_path.replace(/original\.pdf$/, 'signed.pdf');
    await files.upload(finalPath, bytes);
    await db.update('envelopes', 'id=' + eq(envelope.id), {final_path: finalPath, final_sha256: await sha256Hex(bytes)});
    await db.insert('events', {envelope_id: envelope.id, kind: 'completed', at: completedAt});
    const name = envelope.title.replace(/[\\/:*?"<>|]+/g, ' ').trim() + ' (signed).pdf';
    const attachment = bytes.length <= ATTACH_LIMIT ? {name, bytes} : null;
    const link = attachment ? null : await files.signedUrl(finalPath, 7 * 24 * 3600, name);
    const people = [{name: envelope.sender_name || envelope.owner_email, email: envelope.owner_email}, ...recipients];
    const sent = new Set();
    for (const person of people) {
      if (sent.has(person.email)) continue;
      sent.add(person.email);
      await sendEmail(config, {to: person.email, ...completedEmail(envelope, person.name, link), attachment}, context.fetch)
        .catch(error => console.error('Completion email failed', error));
    }
  } catch (error) {
    await db.update('envelopes', 'id=' + eq(envelope.id), {status: 'sent', completed_at: null});
    throw error;
  }
}

async function sign(context, request, token, values, consent) {
  const {db, config} = context;
  if (consent !== true) throw new RequestError('Agree to sign electronically first.');
  const {recipient, envelope} = await load(context, token);
  const closed = closedState(envelope, recipient);
  if (closed) throw new RequestError({
    completed: 'This document is already complete.', signed: 'You have already signed this document.', declined: 'This request was declined.',
    cancelled: 'The sender cancelled this request.', expired: 'This request has expired. Ask the sender for a new one.', waiting: 'It is not your turn to sign yet.',
  }[closed.state], 409);

  const fields = await db.select('fields', 'recipient_id=' + eq(recipient.id) + '&select=id,kind,required');
  const clean = validateValues(fields, values, recipient);
  const now = new Date().toISOString();
  const claimed = await db.update('recipients', 'id=' + eq(recipient.id) + '&status=in.(sent,viewed)', {
    status: 'signed', signed_at: now, signed_ip: clientIp(request), signed_user_agent: userAgent(request),
  });
  if (!claimed.length) throw new RequestError('You have already signed this document.', 409);
  for (const [id, value] of Object.entries(clean)) {
    await db.update('fields', 'id=' + eq(id) + '&recipient_id=' + eq(recipient.id), {value});
  }
  await db.insert('events', {envelope_id: envelope.id, recipient_id: recipient.id, kind: 'signed', ip: clientIp(request), user_agent: userAgent(request), at: now});

  const recipients = await db.select('recipients', 'envelope_id=' + eq(envelope.id) + '&order=order_index.asc');
  if (allSigned(recipients)) {
    await finish(context, envelope);
    return json({state: 'completed'});
  }
  const next = recipientsToNotify(recipients, envelope.ordered);
  if (next.length) await notify({...context, request}, envelope, next);
  const remaining = recipients.filter(other => other.status !== 'signed').length;
  await sendEmail(config, {to: envelope.owner_email, ...signedNoticeEmail(envelope, recipient, remaining)}, context.fetch)
    .catch(error => console.error('Signed notice failed', error));
  return json({state: 'signed', remaining});
}

async function decline(context, request, token, reason) {
  const {db, config} = context;
  const {recipient, envelope} = await load(context, token);
  if (closedState(envelope, recipient)) throw new RequestError('This request can no longer be declined.', 409);
  const text = String(reason ?? '').replace(/\s+/g, ' ').trim().slice(0, 500);
  const claimed = await db.update('recipients', 'id=' + eq(recipient.id) + '&status=in.(sent,viewed)', {status: 'declined', decline_reason: text || null});
  if (!claimed.length) throw new RequestError('This request can no longer be declined.', 409);
  await db.update('envelopes', 'id=' + eq(envelope.id) + '&status=eq.sent', {status: 'declined'});
  await db.insert('events', {envelope_id: envelope.id, recipient_id: recipient.id, kind: 'declined', ip: clientIp(request), user_agent: userAgent(request)});
  await sendEmail(config, {to: envelope.owner_email, ...declinedEmail(envelope, recipient, text)}, context.fetch)
    .catch(error => console.error('Declined notice failed', error));
  return json({state: 'declined'});
}

async function download(context, token) {
  const {files} = context;
  const {envelope} = await load(context, token);
  if (envelope.status !== 'completed' || !envelope.final_path) throw new RequestError('The signed PDF is ready once everyone has signed.', 409);
  const name = envelope.title.replace(/[\\/:*?"<>|]+/g, ' ').trim() + ' (signed).pdf';
  return json({url: await files.signedUrl(envelope.final_path, 600, name), name});
}

export function signerHandler(env, {PDFLib, fetch: fetchImpl = fetch} = {}) {
  const config = settings(env);
  const context = {config, PDFLib, fetch: fetchImpl, db: database(config, fetchImpl), files: storage(config, 'envelopes', fetchImpl)};
  return serve(async request => {
    const body = await request.json().catch(() => ({}));
    switch (body.action) {
      case 'open': return open(context, request, body.token);
      case 'sign': return sign(context, request, body.token, body.values, body.consent);
      case 'decline': return decline(context, request, body.token, body.reason);
      case 'download': return download(context, body.token);
      default: throw new RequestError('Unknown action.');
    }
  });
}
