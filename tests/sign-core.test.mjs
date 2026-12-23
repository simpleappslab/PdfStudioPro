import test from 'node:test';
import assert from 'node:assert/strict';
import forge from 'node-forge';
import * as PDFLib from 'pdf-lib';
import {
  readDigitalId, createTestId, certificateWarnings, appearanceLines, stampRect,
  signPdf, verifySignature, hasSignatures, preparePdf, signedBytes,
} from '../ui/sign-core.mjs';

const keys = forge.pki.rsa.generateKeyPair({bits: 2048, e: 0x10001});
const now = new Date(Date.UTC(2026, 11, 18, 6, 30));
const p12 = createTestId(forge, {name: 'Alex Morgan', email: 'alex@example.com', password: 'secret', keys, now});

async function samplePdf(pages = 2) {
  const doc = await PDFLib.PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage([595, 842]).drawText('Page ' + (i + 1), {x: 72, y: 760});
  return doc.save();
}

test('reads a digital ID and describes it', () => {
  const id = readDigitalId(forge, p12, 'secret');
  assert.equal(id.name, 'Alex Morgan');
  assert.equal(id.email, 'alex@example.com');
  assert.equal(id.selfSigned, true);
  assert.ok(id.key && id.certificate);
  assert.deepEqual(certificateWarnings(id, now).map(w => w.level), ['warning']);
  const expired = new Date(now); expired.setFullYear(now.getFullYear() + 5);
  assert.equal(certificateWarnings(id, expired)[0].level, 'error');
});

test('rejects a wrong password and files that are not IDs', () => {
  assert.throws(() => readDigitalId(forge, p12, 'nope'), /password/);
  assert.throws(() => readDigitalId(forge, new Uint8Array([1, 2, 3]), 'x'), /not a digital ID/);
});

test('stamp text and position', () => {
  const id = {name: 'Alex Morgan'};
  assert.deepEqual(appearanceLines(id, {reason: 'Approved', location: '', date: now}),
    ['Digitally signed by Alex Morgan', 'Date: 2026-12-18 06:30 UTC', 'Reason: Approved']);
  assert.deepEqual(stampRect(595, 842, 'bottom-right'), {x: 339, y: 36, width: 220, height: 64});
  assert.deepEqual(stampRect(595, 842, 'top-left'), {x: 36, y: 742, width: 220, height: 64});
});

test('signs a PDF so that the signature verifies', async () => {
  const id = readDigitalId(forge, p12, 'secret');
  const original = await samplePdf();
  assert.equal(await hasSignatures(PDFLib, original), false);
  const signed = await signPdf(PDFLib, forge, original, id, {pageIndex: 1, reason: 'Approved', location: 'Pune', date: now});
  const result = verifySignature(forge, signed);
  assert.deepEqual(result, {valid: true, signer: 'Alex Morgan'});
  assert.equal(await hasSignatures(PDFLib, signed), true);
  const text = new TextDecoder('latin1').decode(signed);
  assert.match(text, /\/SubFilter \/adbe\.pkcs7\.detached/);
  assert.match(text, /\/FT \/Sig/);
  const reopened = await PDFLib.PDFDocument.load(signed);
  assert.equal(reopened.getPageCount(), 2);
});

test('any change after signing is detected', async () => {
  const id = readDigitalId(forge, p12, 'secret');
  const signed = await signPdf(PDFLib, forge, await samplePdf(1), id, {date: now});
  const tampered = new Uint8Array(signed);
  const at = new TextDecoder('latin1').decode(tampered).indexOf('Page 1');
  tampered[at + 5] = '9'.charCodeAt(0);
  assert.equal(verifySignature(forge, tampered).valid, false);
});

test('the signed range leaves out exactly the signature gap', async () => {
  const id = readDigitalId(forge, p12, 'secret');
  const prepared = await preparePdf(PDFLib, await samplePdf(1), id, {date: now});
  assert.equal(prepared.range[0], 0);
  assert.equal(prepared.range[1] + (prepared.end - prepared.start) + prepared.range[3], prepared.bytes.length);
  assert.equal(signedBytes(prepared).length, prepared.range[1] + prepared.range[3]);
});
