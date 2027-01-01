// Runs the web views of the exported iPhone app the way the phone does: from files, behind a message bridge.
import assert from 'node:assert/strict';
import {readdir, readFile} from 'node:fs/promises';
import path from 'node:path';
import {after, before, test} from 'node:test';

import {encrypt} from '@wasm-zoo/qpdf';

import {app, launch, receiptPhoto} from './helpers.mjs';

const folder = path.join(app, 'dist/ios/www.bundle');
const assets = {
  eng: '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', hin: '@tesseract.js-data/hin/4.0.0_best_int/hin.traineddata.gz',
  'hindi-font': '@expo-google-fonts/noto-sans-devanagari/400Regular/NotoSansDevanagari_400Regular.ttf',
  'qpdf.wasm': '@wasm-zoo/qpdf/qpdf-core.wasm',
};
const files = new Map();
const errors = [];
let browser, pdf, ocr;

/** Opens one web view and returns a function that runs a job in it. */
async function host(html) {
  const page = await browser.newPage();
  page.on('pageerror', error => errors.push(error.stack));
  const waiting = [], running = new Map();
  const actions = {
    take: () => waiting.shift() ?? null,
    finish: (key, result, error) => { const [resolve, reject] = running.get(key); if (error === null) resolve(JSON.parse(result)); else reject(Error(error)); },
    readFile: id => files.get(id),
    writeFile: (id, data) => { files.set(id, data); },
    readAsset: name => readFile(path.join(app, 'node_modules', assets[name]), 'base64'),
  };
  const names = Object.keys(actions);
  await page.exposeFunction('toPhone', async message => {
    const {type, data} = JSON.parse(message);
    if (type !== '$$native_action') return null;
    return {type: '$$native_action_result', data: {uid: data.uid, actionId: data.actionId, result: await actions[data.actionId](...data.args)}};
  });
  await page.addInitScript(names => {
    window.ReactNativeWebView = {
      injectedObjectJson: () => JSON.stringify({EXPO_DOM_HOST_OS: 'ios', initialProps: {names, props: {tick: 0}}}),
      postMessage: message => window.toPhone(message).then(detail => detail && window.dispatchEvent(new CustomEvent('$$dom_event', {detail}))),
    };
  }, names);
  await page.goto('file://' + path.join(folder, html));
  let tick = 0;
  return (op, args) => new Promise((resolve, reject) => {
    running.set(++tick, [resolve, reject]);
    waiting.push({key: tick, op, args: JSON.stringify(args)});
    page.evaluate(([names, tick]) => window.dispatchEvent(new CustomEvent('$$dom_event', {detail: {type: '$$props', data: {names, props: {tick}}}})), [names, tick]);
  });
}

before(async () => {
  browser = await launch();
  for (const html of (await readdir(folder)).filter(name => name.endsWith('.html'))) {
    const script = /src="\.\/(\w+\.js)"/.exec(await readFile(path.join(folder, html), 'utf8'))[1];
    const isPdf = (await readFile(path.join(folder, script), 'utf8')).includes('flattenPhoto');
    if (isPdf) pdf = await host(html); else ocr = await host(html);
  }
});
after(() => browser.close());

test('draws a page and keeps marks', {timeout: 60000}, async () => {
  await pdf('sample', {out: 'sample'});
  const {pages} = await pdf('info', {id: 'sample'});
  assert.equal(pages.length, 2);
  await pdf('render', {id: 'sample', page: 0, width: 800, out: 'page.jpg'});
  await pdf('rest', {});
  assert.ok(files.get('page.jpg').length > 10000);
  await pdf('setObjects', {id: 'sample', page: 0, objects: [{id: 'a', kind: 'text', color: '#10183a', x: 50, y: 300, w: 200, h: 20, r: 0, text: 'Asha वर्मा', size: 16}]});
  assert.equal((await pdf('objects', {id: 'sample'}))[0][0].text, 'Asha वर्मा');
});

test('reads a photo of a receipt in English and Hindi', {timeout: 120000}, async () => {
  files.set('photo', (await receiptPhoto(browser)).toString('base64'));
  const {corners} = await pdf('findPage', {id: 'photo'});
  assert.ok(corners, 'the page edges are found');
  await pdf('flattenPhoto', {id: 'photo', corners, filter: 'auto', maxSide: 2200, out: 'flat.jpg'});
  await pdf('photos', {images: ['flat.jpg'], out: 'scan'});
  assert.deepEqual(await pdf('unread', {id: 'scan'}), [true]);
  const words = await ocr('read', {image: 'flat.jpg', language: 'eng+hin'});
  await pdf('textLayer', {id: 'scan', pages: [{page: 0, words}], out: 'scan'});
  const [text] = await pdf('text', {id: 'scan'});
  assert.match(text, /The deposit remains with the landlord/);
  assert.match(text, /यह रसीद किराए के भुगतान के लिए/);
});

test('locks and unlocks a PDF', {timeout: 60000}, async () => {
  await pdf('sample', {out: 'plain'});
  await pdf('lock', {id: 'plain', password: 'कुंजी 42', out: 'locked'});
  await assert.rejects(pdf('info', {id: 'locked'}), /locked with a password/);
  assert.equal(await pdf('unlock', {id: 'locked', password: 'wrong', out: 'open'}), 'none');
  assert.equal(files.has('open'), false);
  assert.equal(await pdf('unlock', {id: 'locked', password: 'कुंजी 42', out: 'open'}), 'all');
  assert.deepEqual(await pdf('info', {id: 'open'}), await pdf('info', {id: 'plain'}));
  // A password for reading is not one for changing.
  const both = await encrypt(Buffer.from(files.get('plain'), 'base64'), {password: 'reader', ownerPassword: 'owner'});
  files.set('both', Buffer.from(both).toString('base64'));
  assert.equal(await pdf('unlock', {id: 'both', password: 'reader', out: 'open'}), 'read');
  assert.equal(await pdf('unlock', {id: 'both', password: 'owner', out: 'open'}), 'all');
});

test('removes what is blacked out', {timeout: 60000}, async () => {
  await pdf('sample', {out: 'private'});
  const {pages} = await pdf('info', {id: 'private'});
  const [line] = await pdf('lines', {id: 'private', page: 0});
  const [x, y, w, h] = line.quad;
  await pdf('redact', {id: 'private', boxes: [{page: 0, box: line.quad}], out: 'public'});
  assert.deepEqual((await pdf('info', {id: 'public'})).pages, pages);
  assert.deepEqual(await pdf('text', {id: 'public'}), pages.map(() => ''));
  // Only pictures are left in the file, and the place is black in them.
  await pdf('render', {id: 'public', page: 0, width: 800, out: 'public.jpg'});
  const page = await browser.newPage();
  const shades = await page.evaluate(async ([jpeg, box, width]) => {
    const image = new Image();
    image.src = 'data:image/jpeg;base64,' + jpeg;
    await image.decode();
    const canvas = Object.assign(document.createElement('canvas'), {width: image.width, height: image.height});
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const [x, y, w, h] = box.map(n => Math.round(n * image.width / width));
    const {data} = context.getImageData(x, y, w, h);
    let brightest = 0;
    for (let i = 0; i < data.length; i += 4) brightest = Math.max(brightest, data[i], data[i + 1], data[i + 2]);
    return brightest;
  }, [files.get('public.jpg'), [x, y, w, h], pages[0].w]);
  assert.ok(shades < 24, `the brightest dot under the box is ${shades}`);
  await page.close();
});

test('no web view reported an error', () => assert.deepEqual(errors, []));
