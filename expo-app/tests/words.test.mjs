import 'regenerator-runtime/runtime.js';

import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';

import fontkit from '@pdf-lib/fontkit';
import * as pdfLib from 'pdf-lib';
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';

import {addInvisibleFont, invisibleWord} from '../src/engine/invisible-font.ts';
import {shapeByScript} from '../src/engine/shaping.mjs';
import {textFromWords, wordsFromTsv} from '../src/engine/words.ts';

const font = await readFile(new URL('../node_modules/@expo-google-fonts/noto-sans-devanagari/400Regular/NotoSansDevanagari_400Regular.ttf', import.meta.url));

test('the reading table becomes words and lines, without the specks', () => {
  const table = [
    '1\t1\t0\t0\t0\t0\t0\t0\t1000\t2000\t-1\t',
    '5\t1\t1\t1\t1\t1\t100\t200\t300\t100\t96\tRent',
    '5\t1\t1\t1\t1\t2\t500\t200\t100\t100\t12\t~',
    '5\t1\t1\t1\t2\t1\t100\t400\t300\t100\t91\tकिराए',
  ].join('\n');
  const words = wordsFromTsv(table);
  assert.deepEqual(words[0], {text: 'Rent', line: 0, box: [.1, .1, .4, .15]});
  assert.equal(textFromWords(words), 'Rent\nकिराए');
  assert.deepEqual(wordsFromTsv(''), []);
});

test('words added to a scan come back exactly as they were read', async () => {
  const doc = await pdfLib.PDFDocument.create();
  const page = doc.addPage([400, 400]);
  const key = page.node.newFontDictionary('Read', addInvisibleFont(doc, font));
  const words = ['Rent', 'किराए', 'हिन्दी', '₹18,500'];
  words.forEach((word, i) => page.pushOperators(...invisibleWord(key, word, {x: 20 + i * 90, y: 200, width: 80, height: 20, angle: 0})));
  const read = await (await getDocument({data: await doc.save(), verbosity: 0}).promise).getPage(1);
  assert.equal((await read.getTextContent()).items.map(item => item.str).join('').trim(), words.join(' '));
});

test('Hindi keeps its joined letters after an English word', () => {
  const shaped = shapeByScript(fontkit).create(font);
  const ids = text => shaped.layout(text).glyphs.map(glyph => glyph.id);
  const hindi = ids('हिन्दी');
  assert.ok(hindi.length < 'हिन्दी'.length, 'letters are joined');
  assert.deepEqual(ids('Asha हिन्दी').slice(-hindi.length), hindi);
  assert.deepEqual(ids(''), []);
});
