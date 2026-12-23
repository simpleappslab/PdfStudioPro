import test from 'node:test';
import assert from 'node:assert/strict';
import * as PDFLib from 'pdf-lib';
import {textWriter} from '../ui/text-font.mjs';

const noFallback = async () => { throw Error('fallback font requested'); };

test('Western text uses the standard font and never loads the extra one', async () => {
  const doc = await PDFLib.PDFDocument.create();
  const writer = await textWriter(PDFLib, doc, ['Café 5 €'], {loadFont: noFallback});
  const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
  assert.equal(writer.width('Café', 10), font.widthOfTextAtSize('Café', 10));
  writer.draw(doc.addPage(), 'Café', {x: 10, y: 10, size: 10, angle: 90});
  await doc.save();
});

test('Hindi and the rupee sign ask for the extra font instead of printing question marks', async () => {
  const doc = await PDFLib.PDFDocument.create();
  await assert.rejects(textWriter(PDFLib, doc, ['Paid ₹500'], {loadFont: noFallback}), /fallback font requested/);
});
