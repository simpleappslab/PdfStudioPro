import test from 'node:test';
import assert from 'node:assert/strict';
import * as lib from 'pdf-lib';
import {
  bounds, resize, simplify, inkFrom, lineFrom, lineEnds, layerTransform, toPageSpace, toRecord, fromRecord,
  writeObject, readObjects, removeObject, readImage, flattenObjects, pageBox,
} from '../ui/annot-core.mjs';

const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'));
const near = (actual, expected) => actual.forEach((value, index) => assert.ok(Math.abs(value - expected[index]) < .02, `${actual} vs ${expected}`));
const text = {kind: 'text', x: 40, y: 50, w: 120, h: 30, r: 0, text: 'Hello', size: 14, color: '#112233', align: 'left', font: 'Helvetica'};

async function setup(rotation = 0) {
  const doc = await lib.PDFDocument.create();
  const page = doc.addPage([300, 400]);
  page.setRotation(lib.degrees(rotation));
  const font = await doc.embedFont('Helvetica');
  return {doc, page, fontFor: async () => font};
}

test('page space and the shown page agree for every rotation', () => {
  for (const rotation of [0, 90, 180, 270]) {
    const [a, b, c, d, e, f] = layerTransform(rotation, 300, 400);
    const shown = [a * 20 + c * 70 + e, b * 20 + d * 70 + f];
    near(toPageSpace(rotation, 300, 400, ...shown), [20, 70]);
  }
});

test('bounds and resize respect rotation and keep the far corner still', () => {
  const box = {kind: 'rect', x: 0, y: 0, w: 100, h: 20, r: 90};
  near(bounds(box), [40, -40, 60, 60]);
  near(Object.values(resize({...box, r: 0}, 'se', 10, 5)), [0, 0, 110, 25]);
  near(Object.values(resize({...box, r: 0}, 'nw', 10, 5)), [10, 5, 90, 15]);
  const turned = resize(box, 'e', 0, 10);
  assert.equal(Math.round(turned.w), 110);
  near([bounds({...box, ...turned})[1]], [-40]);
  const ratio = resize({...box, r: 0}, 'se', 100, 0, {keepRatio: true});
  assert.equal(ratio.w / ratio.h, 5);
});

test('simplify keeps ends and corners', () => {
  const points = [...Array(50)].map((_, i) => [i, 0]).concat([...Array(50)].map((_, i) => [49, i]));
  assert.deepEqual(simplify(points), [[0, 0], [49, 0], [49, 49]]);
});

test('lines remember their direction', () => {
  const line = lineFrom('arrow', [100, 80], [20, 10], {width: 2, color: '#000000'});
  const [from, to] = lineEnds(line);
  near([line.x + from[0], line.y + from[1], line.x + to[0], line.y + to[1]], [100, 80, 20, 10]);
});

test('records reject damaged or unexpected data', () => {
  assert.equal(fromRecord('nope'), null);
  assert.equal(fromRecord('{"v":1,"kind":"script","x":0}'), null);
  assert.equal(fromRecord(JSON.stringify({v: 1, ...text, x: null})), null);
  assert.equal(fromRecord(JSON.stringify({v: 1, ...text, color: 'url(x)'})), null);
  assert.equal(fromRecord(toRecord({...text, ref: {}, id: 4})).text, 'Hello');
});

test('objects round-trip through a saved file, update in place and can be removed', async () => {
  const {doc, page, fontFor} = await setup();
  const objects = [
    {...text},
    inkFrom([[[10, 10], [20, 30], [40, 12]]], {width: 2, color: '#ff0000'}),
    lineFrom('arrow', [10, 10], [90, 60], {width: 2, color: '#00ff00'}),
    {kind: 'ellipse', x: 5, y: 5, w: 60, h: 40, r: 30, width: 2, color: '#000000', fill: '#ffee00'},
    {kind: 'highlight', quads: [[10, 10, 50, 12], [10, 24, 30, 12]], color: '#ffe14d'},
    {kind: 'image', x: 10, y: 10, w: 20, h: 20, r: 0, image: {bytes: PNG, type: 'image/png'}},
    {kind: 'note', x: 10, y: 10, w: 22, h: 22, r: 0, text: 'Check this', color: '#ffd84d'},
  ];
  for (const object of objects) await writeObject(lib, doc, page, object, {fontFor});
  const again = await lib.PDFDocument.load(await doc.save());
  const read = readObjects(lib, again, again.getPage(0));
  assert.deepEqual(read.map(object => object.kind), objects.map(object => object.kind));
  assert.equal(read[6].text, 'Check this');
  const image = readImage(lib, again, read[5].imageRef);
  assert.equal(image.width, 1);
  assert.equal(image.rgba.length, 4);

  const objectCount = again.context.enumerateIndirectObjects().length;
  await writeObject(lib, again, again.getPage(0), {...read[0], x: 100}, {fontFor: async () => again.embedFont('Helvetica')});
  assert.ok(again.context.enumerateIndirectObjects().length <= objectCount + 1);
  removeObject(lib, again, again.getPage(0), read[1].ref);
  const last = await lib.PDFDocument.load(await again.save());
  const final = readObjects(lib, last, last.getPage(0));
  assert.equal(final.length, 6);
  assert.equal(final[0].x, 100);
  const rect = last.context.lookup(final[0].ref).lookup(lib.PDFName.of('Rect')).asArray().map(value => value.asNumber());
  near(rect, [100, 320, 220, 350]);
});

test('positions follow the crop box', async () => {
  const {doc, page, fontFor} = await setup();
  page.setCropBox(20, 30, 200, 300);
  assert.deepEqual(pageBox(page), [20, 30, 200, 300]);
  const ref = await writeObject(lib, doc, page, {...text, x: 0, y: 0}, {fontFor});
  near(doc.context.lookup(ref).lookup(lib.PDFName.of('Rect')).asArray().map(value => value.asNumber()), [20, 300, 140, 330]);
});

test('flattening turns objects into page content but leaves other annotations', async () => {
  const {doc, page, fontFor} = await setup(90);
  await writeObject(lib, doc, page, {...text, r: 15}, {fontFor});
  page.node.addAnnot(doc.context.register(doc.context.obj({Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 10, 10]})));
  assert.equal(flattenObjects(lib, doc), 1);
  const again = await lib.PDFDocument.load(await doc.save());
  assert.equal(again.getPage(0).node.Annots().size(), 1);
  assert.equal(readObjects(lib, again, again.getPage(0)).length, 0);
});
