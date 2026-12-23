import test from 'node:test';
import assert from 'node:assert/strict';
import * as lib from 'pdf-lib';
import {moveItems, applyPlan} from '../ui/organizer-core.mjs';

const engine = {open: bytes => lib.PDFDocument.load(bytes, {updateMetadata: false})};
async function sample(sizes, {form = false} = {}) {
  const doc = await lib.PDFDocument.create();
  doc.setTitle('Kept title');
  sizes.forEach((size, index) => {
    const page = doc.addPage([size, 100]);
    if (form) doc.getForm().createTextField('field' + index).addToPage(page, {x: 5, y: 5, width: 50, height: 20});
  });
  return doc.save();
}
const widths = async bytes => (await engine.open(bytes)).getPages().map(page => page.getWidth());

test('moveItems keeps the moved pages together', () => {
  const list = ['a', 'b', 'c', 'd', 'e'];
  assert.deepEqual(moveItems(list, x => 'bd'.includes(x), 5), ['a', 'c', 'e', 'b', 'd']);
  assert.deepEqual(moveItems(list, x => 'bd'.includes(x), 0), ['b', 'd', 'a', 'c', 'e']);
  assert.deepEqual(moveItems(list, x => x === 'c', 3), list);
});
test('reorders, deletes, duplicates, turns and inserts in one go', async () => {
  const main = await sample([101, 102, 103]), other = await sample([201, 202]);
  const bytes = await applyPlan(lib, engine, [main, other], [
    {source: 0, page: 2, turn: 90}, {source: 1, page: 1, turn: 0}, {source: 0, page: 0, turn: 0}, {source: 0, page: 0, turn: 180}, {source: 0, page: 0, turn: 0},
  ]);
  assert.deepEqual(await widths(bytes), [103, 202, 101, 101, 101]);
  const doc = await engine.open(bytes);
  assert.deepEqual(doc.getPages().map(page => page.getRotation().angle), [90, 0, 0, 180, 0]);
  assert.equal(doc.getTitle(), 'Kept title');
});
test('extract makes a new file with only the chosen pages', async () => {
  assert.deepEqual(await widths(await applyPlan(lib, engine, [await sample([101, 102, 103])], [{source: 0, page: 1, turn: 0}], {copy: true})), [102]);
});
test('fields on deleted pages leave the form', async () => {
  const bytes = await applyPlan(lib, engine, [await sample([101, 102], {form: true})], [{source: 0, page: 1, turn: 0}]);
  assert.deepEqual((await engine.open(bytes)).getForm().getFields().map(field => field.getName()), ['field1']);
});
test('refuses an empty plan', async () => {
  await assert.rejects(applyPlan(lib, engine, [await sample([101])], []), /at least one page/);
});

test('the content of deleted pages leaves the file, even when a bookmark or link points to it', async () => {
  const doc = await lib.PDFDocument.create();
  for (const word of ['KEEP', 'SECRET', 'KEEP']) doc.addPage([200, 100]).drawText(word, {x: 5, y: 50, size: 10});
  doc.catalog.set(lib.PDFName.of('OpenAction'), doc.context.obj([doc.getPage(1).ref, 'Fit']));
  const words = async bytes => {
    const saved = await engine.open(bytes);
    return saved.context.enumerateIndirectObjects().filter(([, item]) => item instanceof lib.PDFRawStream)
      .map(([, item]) => Buffer.from(lib.decodePDFRawStream(item).decode()).toString()).join('\n');
  };
  const hex = word => Buffer.from(word).toString('hex').toUpperCase();
  const before = await doc.save();
  assert.ok((await words(before)).includes(hex('SECRET')));
  const after = await applyPlan(lib, engine, [before], [{source: 0, page: 2, turn: 0}, {source: 0, page: 0, turn: 0}]);
  assert.ok(!(await words(after)).includes(hex('SECRET')));
  assert.equal((await words(after)).split(hex('KEEP')).length, 3);
  assert.equal((await engine.open(after)).getPageCount(), 2);
});
