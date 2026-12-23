import test from 'node:test';
import assert from 'node:assert/strict';
import * as PDFLib from 'pdf-lib';
import {
  validateRequest, recipientsToNotify, allSigned, newToken, isToken, sha256Hex, validateValues,
  buildCompletedPdf, inviteEmail, escapeHtml, signingLink, winAnsi, RequestError,
} from '../backend/supabase/functions/_shared/core.mjs';
import {officeExtension} from '../backend/supabase/functions/_shared/convert-handler.mjs';

const A4 = {x: 0, y: 0, width: 595.28, height: 841.89};
const A4_SIZE = [A4.width, A4.height];
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const request = (overrides = {}) => ({
  title: '  Lease  agreement ', message: 'Please sign', senderName: 'Alex',
  signers: [{name: 'Sam Lee', email: 'Sam@Example.com'}, {name: 'Jo Park', email: 'jo@example.org'}],
  fields: [
    {signer: 0, kind: 'signature', page: 0, x: 50, y: 60, width: 180, height: 40},
    {signer: 1, kind: 'signature', page: 1, x: 500, y: 820, width: 180, height: 40},
    {signer: 1, kind: 'date', page: 1, x: 50, y: 60, width: 100, height: 20},
  ],
  ...overrides,
});

test('validateRequest cleans signers and clamps fields to the page', () => {
  const clean = validateRequest(request(), [A4, A4]);
  assert.equal(clean.title, 'Lease agreement');
  assert.equal(clean.signers[0].email, 'sam@example.com');
  assert.equal(clean.ordered, true);
  const clamped = clean.fields[1];
  assert.ok(clamped.x + clamped.width <= A4.width + 1e-9);
  assert.ok(clamped.y + clamped.height <= A4.height + 1e-9);
});

test('validateRequest explains what is missing', () => {
  assert.throws(() => validateRequest(request({signers: []}), [A4]), /at least one person/);
  assert.throws(() => validateRequest(request({signers: [{name: 'A', email: 'nope'}]}), [A4, A4]), /email address for A/);
  assert.throws(() => validateRequest(request({signers: [{name: 'A', email: 'a@b.co'}, {name: 'B', email: 'A@b.co'}]}), [A4, A4]), /listed twice/);
  assert.throws(() => validateRequest(request({fields: [{signer: 0, kind: 'signature', page: 3, x: 1, y: 1, width: 50, height: 20}]}), [A4]), /page that does not exist/);
  assert.throws(() => validateRequest(request({fields: [request().fields[0]]}), [A4, A4]), /signature field for Jo Park/);
  assert.throws(() => validateRequest(request(), [A4, A4]) && validateRequest(request({fields: [{signer: 0, kind: 'stamp', page: 0, x: 1, y: 1, width: 9, height: 9}]}), [A4]), RequestError);
});

test('recipientsToNotify follows signing order', () => {
  const people = [
    {order_index: 1, status: 'waiting'}, {order_index: 0, status: 'signed'}, {order_index: 2, status: 'waiting'},
  ];
  assert.deepEqual(recipientsToNotify(people, true), [people[0]]);
  assert.deepEqual(recipientsToNotify(people, false), [people[0], people[2]]);
  assert.deepEqual(recipientsToNotify([{order_index: 0, status: 'viewed'}, {order_index: 1, status: 'waiting'}], true), []);
  assert.equal(allSigned(people), false);
  assert.equal(allSigned(people.map(person => ({...person, status: 'signed'}))), true);
});

test('tokens are random, URL safe and hash to hex', async () => {
  const token = newToken();
  assert.ok(isToken(token));
  assert.notEqual(token, newToken());
  assert.equal(isToken('short'), false);
  assert.match(await sha256Hex(token), /^[0-9a-f]{64}$/);
});

test('validateValues fills dates and names on the server and requires fields', () => {
  const fields = [
    {id: 'a', kind: 'signature', required: true}, {id: 'b', kind: 'date', required: true},
    {id: 'c', kind: 'name', required: true}, {id: 'd', kind: 'checkbox', required: false}, {id: 'e', kind: 'text', required: false},
  ];
  const values = validateValues(fields, {a: PNG, b: '1 Jan 1990', c: 'Someone Else', d: true, e: '  hi  '}, {name: 'Sam Lee'}, new Date('2026-12-18T10:00:00Z'));
  assert.deepEqual(values, {a: PNG, b: '18 Dec 2026', c: 'Sam Lee', d: 'true', e: 'hi'});
  assert.throws(() => validateValues(fields, {}, {name: 'Sam'}), /every required field/);
  assert.throws(() => validateValues(fields, {a: 'data:image/png;base64,AAAA'}, {name: 'Sam'}), /could not be read/);
});

test('buildCompletedPdf draws values and appends a certificate', async () => {
  const original = await PDFLib.PDFDocument.create();
  original.addPage(A4_SIZE);
  const bytes = await original.save();
  const result = await buildCompletedPdf(PDFLib, bytes, {
    envelope: {id: 'env-1', title: 'Lease — “final”', owner_email: 'alex@example.com', sender_name: 'Alex', original_sha256: 'ab'.repeat(32), created_at: '2026-12-18T09:00:00Z', completed_at: '2026-12-18T10:00:00Z'},
    recipients: [{id: 'r1', name: 'Sam Lee', email: 'sam@example.com', order_index: 0, signed_at: '2026-12-18T09:30:00Z', signed_ip: '203.0.113.7', viewed_at: '2026-12-18T09:20:00Z'}],
    fields: [
      {recipient_id: 'r1', kind: 'signature', page: 0, x: 50, y: 60, width: 180, height: 40, value: PNG},
      {recipient_id: 'r1', kind: 'date', page: 0, x: 50, y: 30, width: 100, height: 20, value: '18 Dec 2026'},
      {recipient_id: 'r1', kind: 'checkbox', page: 0, x: 300, y: 30, width: 14, height: 14, value: 'true'},
      {recipient_id: 'r1', kind: 'text', page: 0, x: 300, y: 60, width: 100, height: 20, value: 'Ünïcødé ✓ text'},
    ],
    events: [{kind: 'created', at: '2026-12-18T09:00:00Z'}, {kind: 'signed', recipient_id: 'r1', at: '2026-12-18T09:30:00Z', ip: '203.0.113.7'}],
  });
  const done = await PDFLib.PDFDocument.load(result);
  assert.equal(done.getPageCount(), 2);
  assert.equal(done.getTitle(), 'Lease — “final” (completed)');
});

test('emails escape what people typed', () => {
  const email = inviteEmail({title: '<b>Deal</b>', owner_email: 'a@b.co', sender_name: 'Alex & Co', message: 'Hi <script>'}, {name: 'Sam'}, signingLink('https://x.dev/app/', 'TOKEN'));
  assert.ok(!email.html.includes('<b>Deal</b>'));
  assert.ok(!email.html.includes('<script>'));
  assert.ok(email.html.includes('https://x.dev/app/sign.html#t=TOKEN'));
  assert.equal(escapeHtml('"&\''), '&quot;&amp;&#39;');
  assert.equal(winAnsi('ok ✓'), 'ok ?');
});

test('officeExtension accepts Office formats only', () => {
  assert.equal(officeExtension('Report.DOCX'), 'docx');
  assert.equal(officeExtension('deck.pptx'), 'pptx');
  assert.equal(officeExtension('photo.png'), null);
  assert.equal(officeExtension('noext'), null);
});
