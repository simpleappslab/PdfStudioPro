import test from 'node:test';
import assert from 'node:assert/strict';
import * as lib from 'pdf-lib';
import {operations, parseToUnicode, glyphText, readPage, groupLines, replaceLine, replaceImage, multiply, invert, encodeWith} from '../ui/content-core.mjs';

const ops = source => [...operations(source)];
const embedder = doc => async (text, style) => doc.embedFont(lib.StandardFonts[style.family === 'Times' ? 'TimesRoman' : style.family]);

async function lines(doc, index = 0) {
  const saved = await lib.PDFDocument.load(await doc.save());
  const page = saved.getPage(index);
  const content = await readPage(lib, page);
  return {doc: saved, page, content, lines: groupLines(content.runs)};
}
async function rawPage(source, fonts = {}) {
  const doc = await lib.PDFDocument.create();
  const page = doc.addPage([400, 400]);
  const font = await doc.embedFont(lib.StandardFonts.Helvetica);
  page.node.newFontDictionary('F', font.ref);
  const resources = page.node.Resources().lookup(lib.PDFName.of('Font'));
  resources.set(lib.PDFName.of('F1'), font.ref);
  page.node.set(lib.PDFName.of('Contents'), doc.context.register(doc.context.flateStream(source)));
  return doc;
}

test('tokenises strings, escapes, arrays, dictionaries, comments and inline images', () => {
  const list = ops('% note\n/F1 12 Tf (a\\(b\\)\\101 (x)) Tj [<4142> -20 (c)] TJ /P <</MCID 0>> BDC BI /W 1 ID \x00EI\xff EI Q');
  assert.deepEqual(list.map(item => item.op), ['Tf', 'Tj', 'TJ', 'BDC', 'BI', 'Q']);
  assert.equal(list[1].operands[0].bytes, 'a(b)A (x)');
  assert.deepEqual(list[2].operands[0].array, [{bytes: 'AB'}, -20, {bytes: 'c'}]);
});

test('inverts and multiplies matrices', () => {
  const m = [2, 1, -1, 3, 10, 20];
  assert.deepEqual(multiply(m, invert(m)).map(value => Math.round(value * 1e9) / 1e9 + 0), [1, 0, 0, 1, 0, 0]);
  assert.equal(invert([0, 0, 0, 0, 1, 1]), null);
});

test('reads ToUnicode maps and glyph names', () => {
  const {map} = parseToUnicode('begincodespacerange <0000> <FFFF> endcodespacerange 1 beginbfchar <0003> <0020> endbfchar 2 beginbfrange <0010> <0012> <0041> <0020> <0021> [<0061> <00660069>] endbfrange');
  assert.equal(map.get(3), ' ');
  assert.equal(map.get(0x12), 'C');
  assert.equal(map.get(0x21), 'fi');
  assert.equal(glyphText('eacute'), 'é');
  assert.equal(glyphText('uni20B9'), '₹');
  assert.equal(glyphText('a.sc'), 'a');
  assert.equal(glyphText('nonsense'), '');
});

test('replaces a line in its own font and leaves its neighbours in place', async () => {
  const doc = await rawPage('BT /F1 12 Tf 50 300 Td (Total ) Tj (due) Tj ( today) Tj 0 -20 Td (Next line) Tj ET');
  const before = await lines(doc);
  assert.deepEqual(before.lines.map(line => line.text), ['Total due today', 'Next line']);
  const result = await replaceLine(lib, before.doc, before.page, before.content, before.lines[0], {text: 'Paid'}, embedder(before.doc));
  assert.equal(result.font, 'original');
  const after = await lines(before.doc);
  assert.deepEqual(after.lines.map(line => line.text), ['Paid', 'Next line']);
  assert.equal(after.lines[1].x, 50);
  assert.equal(after.lines[1].y, 280);
});

test('keeps text that follows on the same line where it was', async () => {
  const doc = await rawPage('BT /F1 12 Tf 50 300 Td (Left) Tj 200 0 Td (Right) Tj ET BT /F1 10 Tf 50 200 Td [(A) -9000 (B)] TJ (C) Tj ET');
  const before = await lines(doc);
  const right = before.lines.find(line => line.text === 'Right');
  await replaceLine(lib, before.doc, before.page, before.content, before.lines[0], {text: 'A much longer label', size: 9, color: '#ff0000'}, embedder(before.doc));
  const after = await lines(before.doc);
  const moved = after.lines.find(line => line.text === 'Right');
  assert.ok(Math.abs(moved.x - right.x) < .01);
  assert.equal(moved.color, '#000000');
  const edited = after.lines.find(line => line.text.startsWith('A much'));
  assert.ok(Math.abs(edited.size - 9) < .01);
  assert.equal(edited.color, '#ff0000');
});

test('deletes and moves text, and removes the old bytes from the file', async () => {
  const doc = await rawPage('q 2 0 0 2 0 0 cm BT /F1 12 Tf 1 0 0 1 20 100 Tm 14 TL (Secret) Tj (First) \' (Second) Tj ET Q');
  let state = await lines(doc);
  await replaceLine(lib, state.doc, state.page, state.content, state.lines[0], {text: ''}, embedder(state.doc));
  state = await lines(state.doc);
  assert.deepEqual(state.lines.map(line => line.text), ['FirstSecond']);
  assert.equal(state.lines[0].size, 24);
  const {x, y} = state.lines[0];
  await replaceLine(lib, state.doc, state.page, state.content, state.lines[0], {dx: 30, dy: -10}, embedder(state.doc));
  state = await lines(state.doc);
  assert.ok(Math.abs(state.lines[0].x - x - 30) < .01);
  assert.ok(Math.abs(state.lines[0].y - y + 10) < .01);
  const streams = state.doc.context.enumerateIndirectObjects().filter(([, item]) => item instanceof lib.PDFRawStream);
  for (const [, stream] of streams) {
    assert.ok(!Buffer.from(lib.decodePDFRawStream(stream).decode()).includes('Secret'));
  }
});

test('falls back to another font only when characters are missing', async () => {
  const doc = await rawPage('BT /F1 12 Tf 50 300 Td (Price) Tj ET');
  const state = await lines(doc);
  assert.ok(encodeWith(state.lines[0].font, 'Café'));
  assert.equal(encodeWith(state.lines[0].font, 'Ω'), null);
  const result = await replaceLine(lib, state.doc, state.page, state.content, state.lines[0], {text: 'Cost', family: 'Times'}, embedder(state.doc));
  assert.equal(result.font, 'substitute');
  const after = await lines(state.doc);
  assert.equal(after.lines[0].text, 'Cost');
  assert.match(after.lines[0].font.name, /Times/);
});

test('finds, moves and removes images', async () => {
  const doc = await lib.PDFDocument.create();
  const page = doc.addPage([300, 300]);
  const png = await doc.embedPng('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==');
  page.drawImage(png, {x: 20, y: 30, width: 100, height: 50});
  let state = await lines(doc);
  assert.deepEqual(state.content.images[0].box, [20, 30, 120, 80]);
  replaceImage(lib, state.doc, state.page, state.content, state.content.images[0], [40, 40, 90, 65]);
  state = await lines(state.doc);
  assert.deepEqual(state.content.images[0].box.map(Math.round), [40, 40, 90, 65]);
  replaceImage(lib, state.doc, state.page, state.content, state.content.images[0], null);
  state = await lines(state.doc);
  assert.equal(state.content.images.length, 0);
});

test('keeps content that another page shares', async () => {
  const doc = await rawPage('BT /F1 12 Tf 50 300 Td (Shared) Tj ET');
  const first = doc.getPage(0);
  const second = doc.addPage([400, 400]);
  second.node.set(lib.PDFName.of('Contents'), first.node.get(lib.PDFName.of('Contents')));
  second.node.set(lib.PDFName.of('Resources'), first.node.Resources());
  let state = await lines(doc);
  await replaceLine(lib, state.doc, state.page, state.content, state.lines[0], {text: 'Mine'}, embedder(state.doc));
  assert.equal((await lines(state.doc, 0)).lines[0].text, 'Mine');
  assert.equal((await lines(state.doc, 1)).lines[0].text, 'Shared');
});
