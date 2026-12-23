import test from 'node:test';
import assert from 'node:assert/strict';
import forge from 'node-forge';
import * as PDFLib from 'pdf-lib';
import {
  readDigitalId, createTestId, certificateWarnings, appearanceLines, stampRect,
  signPdf, verifySignature, hasSignatures, preparePdf, signedBytes, embedSignature,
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

test('IDs keep names in any script', () => {
  for (const name of ['रमेश कुमार', 'Zoë Çelik']) {
    assert.equal(readDigitalId(forge, createTestId(forge, {name, password: 'secret', keys, now}), 'secret').name, name);
  }
});

test('brackets in the name and place do not damage the signed file', async () => {
  const id = readDigitalId(forge, createTestId(forge, {name: 'Asha (HR', password: 'secret', keys, now}), 'secret');
  const signed = await signPdf(PDFLib, forge, await samplePdf(), id, {location: 'Pune (HQ', date: now});
  assert.equal(verifySignature(forge, signed).valid, true);
  const doc = await PDFLib.PDFDocument.load(signed);
  const [field] = doc.getForm().getFields();
  const value = field.acroField.dict.lookup(PDFLib.PDFName.of('V'));
  assert.equal(value.lookup(PDFLib.PDFName.of('Location')).decodeText(), 'Pune (HQ');
  assert.equal(value.lookup(PDFLib.PDFName.of('Name')).decodeText(), 'Asha (HR');
});

test('every signature verifies, also those that end in a zero byte', async () => {
  const id = readDigitalId(forge, p12, 'secret');
  const prepared = await preparePdf(PDFLib, await samplePdf(), id, {date: now});
  let endsInZero = null;
  for (let second = 0; second < 5000 && !endsInZero; second++) {
    const signed = embedSignature(forge, prepared, id, new Date(now.getTime() + second * 1000));
    const hex = new TextDecoder('latin1').decode(signed.subarray(prepared.start + 1, prepared.end - 1));
    const length = 4 + Number.parseInt(hex.slice(4, 8), 16);
    if (hex.slice(length * 2 - 2, length * 2) === '00') endsInZero = signed;
  }
  assert.ok(endsInZero);
  assert.equal(verifySignature(forge, endsInZero).valid, true);
});

test('the stamp stays on the visible page when it is turned or cropped', async () => {
  const id = readDigitalId(forge, p12, 'secret');
  for (const rotation of [0, 90, 180, 270]) {
    const doc = await PDFLib.PDFDocument.create();
    const page = doc.addPage([595, 842]);
    page.setCropBox(100, 200, 400, 500);
    page.setRotation(PDFLib.degrees(rotation));
    const prepared = await preparePdf(PDFLib, await doc.save(), id, {date: now});
    const field = (await PDFLib.PDFDocument.load(prepared.bytes)).getForm().getFields()[0];
    const {x, y, width, height} = field.acroField.getWidgets()[0].getRectangle();
    assert.ok(x >= 100 && y >= 200 && x + width <= 500 && y + height <= 700, rotation + ' degrees');
    assert.equal(width > height, rotation % 180 === 0);
  }
});
