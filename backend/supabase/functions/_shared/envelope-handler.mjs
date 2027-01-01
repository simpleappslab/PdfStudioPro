// "envelope" function: a signed-in sender creates, lists, reminds, cancels and downloads requests.
import {
  RequestError, LIMITS, validateRequest, recipientsToNotify, newToken, sha256Hex, inviteEmail, signingLink,
} from './core.mjs';
import {serve, json, settings, requireUser, database, storage, sendEmail, eq, clientIp, userAgent} from './platform.mjs';

const REMIND_AFTER_MS = 60 * 60 * 1000;

export async function notify(context, envelope, recipients, {reminder = false} = {}) {
  const {db, config, request} = context;
  for (const recipient of recipients) {
    const token = newToken();
    const now = new Date().toISOString();
    const patch = {token_hash: await sha256Hex(token)};
    if (reminder) patch.reminded_at = now;
    else Object.assign(patch, {status: 'sent', sent_at: now});
    await db.update('recipients', 'id=' + eq(recipient.id), patch);
    await sendEmail(config, {to: recipient.email, ...inviteEmail(envelope, recipient, signingLink(config.siteUrl, token), {reminder})}, context.fetch);
    await db.insert('events', {envelope_id: envelope.id, recipient_id: recipient.id, kind: reminder ? 'reminded' : 'sent'});
  }
}

async function create(context, request, user) {
  const {db, files, config, PDFLib} = context;
  if (!config.requestsOn) throw new RequestError('Asking others to sign is turned off.', 503);
  const form = await request.formData().catch(() => null);
  const file = form?.get('pdf');
  if (!file || typeof file === 'string') throw new RequestError('Attach the PDF to send.');
  if (file.size > LIMITS.pdfBytes) throw new RequestError('That PDF is over 25 MB. Compress it first.');
  let meta;
  try { meta = JSON.parse(String(form.get('meta') || '')); } catch { throw new RequestError('The request details could not be read.'); }

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const sentToday = await db.count('envelopes', 'owner_id=' + eq(user.id) + '&created_at=gte.' + encodeURIComponent(since));
  if (sentToday >= config.envelopesPerDay) throw new RequestError('You have sent ' + sentToday + ' requests today, the daily limit. Try again tomorrow.', 429);

  const bytes = new Uint8Array(await file.arrayBuffer());
  let pageSizes;
  try {
    const pdf = await PDFLib.PDFDocument.load(bytes, {updateMetadata: false});
    pageSizes = pdf.getPages().map(page => page.getMediaBox());
  } catch {
    throw new RequestError('That PDF could not be opened. If it has a password, remove it first.');
  }
  const clean = validateRequest(meta, pageSizes);

  const id = crypto.randomUUID();
  const originalPath = user.id + '/' + id + '/original.pdf';
  await files.upload(originalPath, bytes);
  const [envelope] = await db.insert('envelopes', {
    id, owner_id: user.id, owner_email: user.email, sender_name: clean.senderName, title: clean.title,
    message: clean.message, ordered: clean.ordered, original_path: originalPath,
    original_sha256: await sha256Hex(bytes), original_pages: pageSizes.length,
  });
  const recipients = await db.insert('recipients', await Promise.all(clean.signers.map(async (signer, index) => ({
    envelope_id: id, order_index: index, name: signer.name, email: signer.email, token_hash: await sha256Hex(newToken()),
  }))));
  const byIndex = new Map(recipients.map(recipient => [recipient.order_index, recipient]));
  if (clean.fields.length) {
    await db.insert('fields', clean.fields.map(field => ({
      envelope_id: id, recipient_id: byIndex.get(field.signer).id, kind: field.kind, page: field.page,
      x: field.x, y: field.y, width: field.width, height: field.height, required: field.required, label: field.label,
    })));
  }
  await db.insert('events', {envelope_id: id, kind: 'created', ip: clientIp(request), user_agent: userAgent(request)});
  try {
    await notify({...context, request}, envelope, recipientsToNotify(recipients, clean.ordered));
  } catch (error) {
    await db.update('envelopes', 'id=' + eq(id), {status: 'voided'});
    throw error;
  }
  return json({id, status: 'sent'});
}

async function ownEnvelope(db, user, id) {
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id)) throw new RequestError('Unknown request.', 404);
  const [envelope] = await db.select('envelopes', 'id=' + eq(id) + '&owner_id=' + eq(user.id) + '&select=*,recipients(*)');
  if (!envelope) throw new RequestError('Unknown request.', 404);
  return envelope;
}

async function list(context, user) {
  const {db} = context;
  const envelopes = await db.select('envelopes',
    'owner_id=' + eq(user.id) + '&order=created_at.desc&limit=50'
    + '&select=id,title,status,ordered,created_at,completed_at,expires_at,recipients(name,email,status,order_index,sent_at,viewed_at,signed_at,reminded_at)');
  const now = Date.now();
  for (const envelope of envelopes) {
    envelope.recipients.sort((a, b) => a.order_index - b.order_index);
    if (envelope.status === 'sent' && Date.parse(envelope.expires_at) < now) {
      envelope.status = 'expired';
      await db.update('envelopes', 'id=' + eq(envelope.id) + '&status=eq.sent', {status: 'expired'});
    }
  }
  return json({envelopes});
}

async function remind(context, request, user, id) {
  const {db} = context;
  const envelope = await ownEnvelope(db, user, id);
  if (envelope.status !== 'sent') throw new RequestError('This request is no longer waiting on anyone.');
  const pending = envelope.recipients.filter(recipient => recipient.status === 'sent' || recipient.status === 'viewed');
  const due = pending.filter(recipient => Date.now() - Date.parse(recipient.reminded_at || recipient.sent_at || 0) > REMIND_AFTER_MS);
  if (!due.length) throw new RequestError(pending.length ? 'You reminded them less than an hour ago.' : 'Nobody needs a reminder right now.', 429);
  await notify({...context, request}, envelope, due, {reminder: true});
  return json({reminded: due.map(recipient => recipient.email)});
}

async function cancel(context, user, id) {
  const {db} = context;
  const envelope = await ownEnvelope(db, user, id);
  if (envelope.status !== 'sent') throw new RequestError('Only a request that is still waiting can be cancelled.');
  await db.update('envelopes', 'id=' + eq(id), {status: 'voided'});
  await db.insert('events', {envelope_id: id, kind: 'voided'});
  return json({status: 'voided'});
}

async function download(context, user, id) {
  const {db, files} = context;
  const envelope = await ownEnvelope(db, user, id);
  const completed = envelope.status === 'completed' && envelope.final_path;
  const path = completed ? envelope.final_path : envelope.original_path;
  const name = envelope.title.replace(/[\\/:*?"<>|]+/g, ' ').trim() + (completed ? ' (signed).pdf' : '.pdf');
  return json({url: await files.signedUrl(path, 600, name), name, completed: Boolean(completed)});
}

export function envelopeHandler(env, {PDFLib, fetch: fetchImpl = fetch} = {}) {
  const config = settings(env);
  const context = {config, PDFLib, fetch: fetchImpl, db: database(config, fetchImpl), files: storage(config, 'envelopes', fetchImpl)};
  return serve(async request => {
    const user = await requireUser(request, config, fetchImpl);
    if ((request.headers.get('content-type') || '').startsWith('multipart/form-data')) return create(context, request, user);
    const body = await request.json().catch(() => ({}));
    switch (body.action) {
      case 'list': return list(context, user);
      case 'remind': return remind(context, request, user, body.id);
      case 'cancel': return cancel(context, user, body.id);
      case 'download': return download(context, user, body.id);
      default: throw new RequestError('Unknown action.');
    }
  });
}
