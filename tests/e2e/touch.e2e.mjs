// Phone behaviour in the browser, and the phone app's own code with the native side replaced by a recorder.
// Set APP to mobile/www (after `npm run stage` there) to include the app tests.
import {describe, test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {serve, launch, openApp, openBytes, sample, settled, at, tool, pageText, documentOf, lib, PHONE} from './helpers.mjs';

const clean = errors => assert.deepEqual(errors.filter(text => !/Service Worker/.test(text)), []);
const home = page => page.evaluate(() => document.querySelector('#workspace-home').click());
/** A finger that goes down, moves and lifts, through Chrome's own touch input. */
async function finger(page, from, to = from, {steps = 8, hold = 0} = {}) {
  const client = await page.context().newCDPSession(page);
  const send = (type, points) => client.send('Input.dispatchTouchEvent', {type, touchPoints: points.map(([x, y]) => ({x, y}))});
  await send('touchStart', [from]);
  if (hold) await page.waitForTimeout(hold);
  if (to !== from) for (let step = 1; step <= steps; step++) {
    await send('touchMove', [[from[0] + (to[0] - from[0]) * step / steps, from[1] + (to[1] - from[1]) * step / steps]]);
    await page.waitForTimeout(16);
  }
  await send('touchEnd', []);
  await client.detach();
}
const middle = async locator => { await locator.scrollIntoViewIfNeeded(); const box = await locator.boundingBox(); return [box.x + box.width / 2, box.y + box.height / 2]; };

/** Stands in for the browser's camera question. `camera.answer` is what the person, or a block, says. */
const fakeCamera = () => {
  const camera = globalThis.camera = {answer: 'refuse', state: 'prompt', asked: 0};
  const status = Object.defineProperty(new EventTarget(), 'state', {get: () => camera.state});
  camera.change = state => { camera.state = state; status.dispatchEvent(new Event('change')); };
  navigator.permissions.query = async () => status;
  navigator.mediaDevices.getUserMedia = async () => {
    camera.asked++;
    if (camera.answer === 'refuse') await new Promise(resolve => setTimeout(resolve, 600));
    if (camera.answer !== 'allow') throw new DOMException('Permission denied', 'NotAllowedError');
    const canvas = document.createElement('canvas');
    canvas.getContext('2d').fillRect(0, 0, 300, 150);
    return camera.stream = canvas.captureStream(5);
  };
};

describe('phone', {concurrency: 4}, () => {
let site, browser;
before(async () => { [site, browser] = await Promise.all([serve(), launch()]); });
after(async () => { await browser.close(); await site?.close(); });

test('recent files: swipe left removes, press and hold shows choices, a tap opens', async () => {
  const {page, context, errors} = await openApp(browser, site.app, await sample(), PHONE);
  await openBytes(page, await sample({pages: 3}), 'second.pdf');
  await home(page);
  await page.waitForTimeout(400);
  const row = page.locator('.home-file').first();
  const face = row.locator('.home-file-open');
  const spot = await middle(face);
  await finger(page, spot, spot, {hold: 600});
  await page.waitForSelector('#action-sheet[open]');
  assert.equal(await page.locator('#action-sheet-title').textContent(), 'test.pdf');
  assert.equal(await page.evaluate(() => PDFStudioBack()), true);
  assert.equal(await page.locator('#action-sheet[open]').count(), 0);
  assert.equal(await page.evaluate(() => document.querySelector('#pdf-app').hasAttribute('data-home')), true, 'holding must not also open the file');
  // A scroll that starts on a row leaves it where it is.
  await finger(page, spot, [spot[0] - 4, spot[1] - 60]);
  assert.equal(await row.getAttribute('data-open'), null);
  const again = await middle(face);
  await finger(page, again, [again[0] - 120, again[1] + 4]);
  await page.waitForTimeout(300);
  assert.equal(await row.getAttribute('data-open'), '');
  await row.locator('.row-remove').tap();
  assert.equal(await page.locator('.home-file').count(), 0);
  assert.equal(await page.locator('.hero-file').textContent(), 'second.pdf');
  await page.locator('.hero-primary').tap();
  await page.waitForFunction(() => !document.querySelector('#pdf-app').hasAttribute('data-home'));
  clean(errors);
  await context.close();
});

test('Home lists recent files above the tools and shows nothing twice', async () => {
  const {page, context, errors} = await openApp(browser, site.app, await sample(), PHONE);
  for (const name of ['two', 'three', 'four', 'five']) await openBytes(page, await sample(), name + '.pdf');
  await home(page);
  await page.waitForFunction(() => document.querySelector('.hero-file')?.textContent === 'five.pdf');
  const names = () => page.locator('.home-file-open strong').allTextContents();
  assert.deepEqual(await names(), ['four.pdf', 'three.pdf']);
  const [files, tools] = await Promise.all(['.home-files', '.home-actions'].map(area => page.locator(area).boundingBox()));
  assert.ok(files.y < tools.y, 'recent files come before the tools');
  assert.equal(await page.locator('.home-action[data-action="scan"]').count(), 0, 'Scan is in the dock');
  await page.getByRole('button', {name: 'Show all 4'}).tap();
  assert.deepEqual(await names(), ['four.pdf', 'three.pdf', 'two.pdf', 'test.pdf']);
  // The file on the top card keeps the choices its row had.
  await page.getByRole('button', {name: 'Choices for five.pdf'}).tap();
  await page.getByRole('button', {name: 'Remove from recent files'}).tap();
  await page.waitForFunction(() => document.querySelector('.hero-file')?.textContent === 'four.pdf');
  clean(errors);
  await context.close();
});

test('back closes one thing at a time and ends on Home', async () => {
  const {page, context, errors} = await openApp(browser, site.app, await sample(), PHONE);
  const back = () => page.evaluate(() => PDFStudioBack());
  const state = () => page.evaluate(() => { const app = document.querySelector('#pdf-app'); return [app.dataset.panel || '', app.hasAttribute('data-markup'), app.hasAttribute('data-search'), app.hasAttribute('data-home')]; });
  await page.click('#dock-markup');
  await page.click('#mobile-tools');
  await page.click('[data-tool-entry="compress"]');
  assert.equal(await page.locator('#document-tools').getAttribute('data-view'), 'tool');
  await back();
  assert.equal(await page.locator('#document-tools').getAttribute('data-view'), 'menu');
  await back();
  assert.deepEqual(await state(), ['', true, false, false]);
  await back();
  assert.deepEqual(await state(), ['', false, false, false]);
  await page.click('#shell-more');
  await back();
  assert.equal(await page.locator('#shell-menu').isVisible(), false);
  await back();
  assert.deepEqual(await state(), ['', false, false, true]);
  assert.equal(await back(), false);
  clean(errors);
  await context.close();
});

test('double tap zooms to that spot and back', async () => {
  const {page, context, errors} = await openApp(browser, site.app, await sample(), PHONE);
  const scale = () => page.evaluate(() => Number(getComputedStyle(document.querySelector('.reader-page')).getPropertyValue('--zoom')));
  const fit = await scale();
  const spot = await at(page, 1, 200, 300);
  // Fixed times, so that a busy computer does not turn a double tap into two single ones.
  const client = await context.newCDPSession(page);
  const twice = async () => {
    const start = Date.now() / 1000;
    for (const [type, time] of [['touchStart', 0], ['touchEnd', .05], ['touchStart', .15], ['touchEnd', .2]]) {
      await client.send('Input.dispatchTouchEvent', {type, timestamp: start + time, touchPoints: type === 'touchStart' ? [{x: spot[0], y: spot[1]}] : []});
    }
    await page.waitForTimeout(300);
  };
  await twice();
  assert.ok(Math.abs(await scale() / fit - 2.2) < .05, 'zoom ' + await scale() / fit);
  await page.waitForTimeout(400);
  await twice();
  assert.ok(Math.abs(await scale() - fit) < .01);
  clean(errors);
  await context.close();
});

test('Continue reopens the version saved last', async () => {
  const {page, context, errors} = await openApp(browser, site.app, await sample(), PHONE);
  // Phones without file handles download a copy, as Safari does.
  await page.evaluate(() => { delete window.showSaveFilePicker; });
  await tool(page, 'text');
  await page.mouse.click(...await at(page, 1, 200, 300));
  await page.keyboard.type('Saved words');
  await page.keyboard.press('Escape');
  await settled(page);
  const download = page.waitForEvent('download');
  await page.click('#shell-save');
  await download;
  await page.waitForFunction(() => !PDFStudioBridge.busy && !PDFStudioBridge.dirty);
  await openBytes(page, await sample({pages: 3}), 'other.pdf');
  await home(page);
  await page.locator('.home-file-open', {hasText: 'test.pdf'}).tap();
  await page.waitForFunction(() => PDFStudioBridge.filename === 'test.pdf' && !PDFStudioBridge.busy);
  await page.waitForFunction(() => PDFStudioEditor.objects.some(object => object.text === 'Saved words'));
  clean(errors);
  await context.close();
});

test('iPhone browsers are shown how to add the app, once', async () => {
  const iPhone = {...PHONE, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1'};
  const {page, context, errors} = await openApp(browser, site.app, null, iPhone);
  await page.getByRole('button', {name: 'How to add it'}).tap();
  assert.equal(await page.locator('.install-steps li').count(), 3);
  await page.getByRole('button', {name: 'Cancel'}).tap();
  await page.getByRole('button', {name: 'Not now'}).tap();
  await page.reload();
  await page.waitForSelector('.home-hero');
  assert.equal(await page.locator('.install-card').count(), 0);
  clean(errors);
  await context.close();
});

test('the steps for adding the app name the buttons of the browser in use', async () => {
  const agent = rest => `Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ${rest}`;
  for (const [rest, words] of [
    ['Version/18.5 Mobile/15E148 Safari/604.1', /Share in your browser/],
    ['Version/26.1 Mobile/15E148 Safari/604.1', /^Tap ••• next to the address, then Share/],
    ['Version/27.0 Mobile/15E148 Safari/604.1', /page menu/],
    ['CriOS/143.0.0.0 Mobile/15E148 Safari/604.1', /at the top, in the address bar/],
    ['Mobile/15E148 Instagram 400.0', /Open this page in Safari first/],
  ]) {
    const {page, context, errors} = await openApp(browser, site.app, null, {...PHONE, userAgent: agent(rest)});
    await page.getByRole('button', {name: 'How to add it'}).tap();
    assert.match(await page.locator('.install-steps li').first().innerText(), words);
    clean(errors);
    await context.close();
  }
});

test('Scan asks for the camera again after it was refused or taken away', async () => {
  const {page, context, errors} = await openApp(browser, site.app, null, PHONE);
  await context.addInitScript(fakeCamera);
  await page.reload();
  await page.waitForFunction(() => globalThis.PDFStudioScanner && globalThis.PDFStudioEditor);
  const asked = () => page.evaluate(() => camera.asked);
  const off = page.locator('.scan-off');
  const scan = page.locator('.workspace-rail').getByRole('button', {name: 'Scan', exact: true});
  await scan.tap();
  await off.waitFor();
  assert.equal(await off.locator('li').count(), 0, 'it can still be asked, so no settings steps');
  assert.equal(await page.locator('.scan-shutter').isVisible(), false);
  await page.getByRole('button', {name: 'Turn on camera'}).tap();
  await page.waitForFunction(() => camera.asked === 2);
  await page.waitForTimeout(700);
  // Closing and tapping Scan again asks too.
  await page.getByRole('button', {name: 'Close scanner'}).tap();
  await scan.tap();
  await page.waitForFunction(() => camera.asked === 3);
  await off.waitFor();
  // Blocked: no question appears, so the steps do.
  await page.evaluate(() => { camera.answer = 'block'; camera.state = 'denied'; });
  await page.getByRole('button', {name: 'Turn on camera'}).tap();
  await off.locator('li').first().waitFor();
  await page.getByRole('button', {name: 'Try again'}).tap();
  await off.getByText('still blocked').waitFor();
  // Allowed in the settings: the camera starts by itself, without another question.
  await page.evaluate(() => { camera.answer = 'allow'; camera.change('granted'); });
  await off.waitFor({state: 'hidden'});
  await page.waitForFunction(() => document.querySelector('.scan-video').srcObject === camera.stream);
  assert.equal(await page.locator('.scan-shutter').isEnabled(), true);
  // Taken away while scanning.
  const before = await asked();
  await page.evaluate(() => { camera.answer = 'refuse'; camera.state = 'prompt'; camera.stream.getTracks()[0].dispatchEvent(new Event('ended')); });
  await off.waitFor();
  assert.equal(await asked(), before + 1, 'asked once, not in a loop');
  clean(errors);
  await context.close();
});
});

describe('phone app', {concurrency: 4, skip: !process.env.APP && 'APP is not set'}, () => {
let site, browser;
before(async () => { [site, browser] = await Promise.all([serve(path.resolve(process.env.APP || '.')), launch()]); });
after(async () => { await browser.close(); await site?.close(); });

/** Stands in for the phone: remembers every call and keeps written files in memory. */
function phone(name) {
  const calls = globalThis.calls = [], files = globalThis.files = {}, listeners = globalThis.listeners = {};
  const log = (kind, result) => async options => { calls.push([kind, options]); return typeof result === 'function' ? result(options) : result; };
  const plugins = {
    App: {getLaunchUrl: log('launch'), minimizeApp: log('minimize')},
    Filesystem: {
      writeFile: log('write', ({path: file, directory, data}) => { if (globalThis.refuse?.(file)) throw Error('refused'); files[directory + '/' + file] = data; return {uri: 'file:///' + directory + '/' + file}; }),
      readdir: log('readdir', ({path: folder, directory}) => ({files: Object.keys(files).filter(file => file.startsWith(directory + '/' + folder)).map(file => ({name: file.split('/').at(-1)}))})),
      deleteFile: log('delete'), rmdir: log('rmdir'),
    },
    Share: {share: log('share', () => { if (globalThis.cancelShare) throw Error('Share canceled'); return {}; })},
    Haptics: {impact: log('impact'), notification: log('notification')},
    SplashScreen: {hide: log('splash')}, SystemBars: {setStyle: log('bars')}, Printer: {printFile: log('print')},
  };
  globalThis.CapacitorCustomPlatform = {name};
  globalThis.Capacitor = {
    PluginHeaders: Object.entries(plugins).map(([plugin, methods]) => ({name: plugin, methods: [...Object.keys(methods).map(method => ({name: method, rtype: 'promise'})), {name: 'addListener', rtype: 'callback'}]})),
    nativePromise: (plugin, method, options) => plugins[plugin][method](options),
    nativeCallback: async (plugin, method, {eventName}, handler) => { listeners[eventName] = handler; return eventName; },
    convertFileSrc: value => value.replace('file://', ''),
  };
}
async function openPhone(name, bytes) {
  const context = await browser.newContext(PHONE);
  await context.addInitScript(phone, name);
  const wrapped = await openApp({newContext: async () => context}, site.url, bytes);
  return {...wrapped, of: kind => wrapped.page.evaluate(wanted => calls.filter(([entry]) => entry === wanted).map(([, options]) => options && {...options, data: undefined}), kind)};
}
async function type(page, text) {
  await tool(page, 'text');
  await page.mouse.click(...await at(page, 1, 200, 300));
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
  await settled(page);
}
const save = async page => { await page.click('#shell-save'); await page.waitForFunction(() => !PDFStudioBridge.busy && !PDFStudioBridge.dirty); };
const saved = page => page.evaluate(() => Object.keys(files).filter(file => file.startsWith('DOCUMENTS/')));

test('Save keeps one file up to date and never replaces another', async () => {
  const {page, context, errors} = await openPhone('android', await sample());
  await type(page, 'One');
  await save(page);
  await type(page, 'Two');
  await save(page);
  assert.deepEqual(await saved(page), ['DOCUMENTS/Pagebrisk PDF/test.pdf']);
  const doc = await lib.PDFDocument.load(Buffer.from(await page.evaluate(() => files['DOCUMENTS/Pagebrisk PDF/test.pdf']), 'base64'));
  assert.equal(doc.getPageCount(), 2);
  // A different PDF with the same name gets a name of its own, on screen too.
  await openBytes(page, await sample({pages: 3}), 'test.pdf');
  await type(page, 'Three');
  await save(page);
  assert.deepEqual(await saved(page), ['DOCUMENTS/Pagebrisk PDF/test.pdf', 'DOCUMENTS/Pagebrisk PDF/test (2).pdf']);
  assert.equal(await page.textContent('#shell-title'), 'test (2)');
  // Reopened from Home, the first one still saves over itself.
  await home(page);
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('pdfstudio.recent')).length === 2);
  await page.waitForTimeout(400);
  await page.locator('.home-file-open', {has: page.getByText('test.pdf', {exact: true})}).tap();
  await page.waitForFunction(() => PDFStudioBridge.filename === 'test.pdf' && !PDFStudioBridge.busy);
  await type(page, 'Four');
  await save(page);
  assert.equal((await saved(page)).length, 2);
  clean(errors);
  await context.close();
});

test('when the phone refuses a save, sharing takes over and cancelling keeps the work unsaved', async () => {
  const {page, context, of} = await openPhone('ios', await sample());
  await type(page, 'Precious');
  await page.evaluate(() => { globalThis.refuse = file => !file.startsWith('exports/'); globalThis.cancelShare = true; });
  await page.click('#shell-save');
  await page.waitForFunction(() => calls.some(([kind]) => kind === 'share') && !PDFStudioBridge.busy);
  assert.equal(await page.evaluate(() => PDFStudioBridge.dirty), true);
  await page.evaluate(() => { globalThis.cancelShare = false; });
  await save(page);
  assert.equal((await of('share')).length, 2);
  await context.close();
});

test('Share and Print hand over the file, and parts of a split go out together', async () => {
  const {page, context, errors, of} = await openPhone('ios', await sample());
  await page.click('#shell-more');
  assert.equal(await page.getByRole('menuitem', {name: 'Save a copy'}).isVisible(), false);
  await page.getByRole('menuitem', {name: 'Share'}).click();
  await page.waitForFunction(() => calls.some(([kind]) => kind === 'share') && !PDFStudioBridge.busy);
  assert.match((await of('share'))[0].files[0], /^file:\/\/\/CACHE\/exports\/[0-9a-f-]+\/test\.pdf$/);
  await page.click('#shell-more');
  await page.getByRole('menuitem', {name: 'Print'}).click();
  await page.waitForFunction(() => calls.some(([kind]) => kind === 'print') && !PDFStudioBridge.busy);
  assert.equal((await of('print'))[0].mimeType, 'application/pdf');
  await page.evaluate(() => { for (const name of ['a.png', 'b.png', 'a.png']) PDFStudioBridge.download(new Uint8Array(4), name, 'image/png'); });
  await page.waitForFunction(() => calls.filter(([kind]) => kind === 'share').length === 2);
  assert.deepEqual((await of('share'))[1].files.map(file => file.split('/').at(-1)), ['a.png', 'b.png', 'a (2).png']);
  clean(errors);
  await context.close();
});

test('a PDF from another app opens once, and any other address is ignored', async () => {
  const {page, context, errors} = await openPhone('android');
  const bytes = Buffer.from(await sample({pages: 4}));
  await page.route('**/incoming/**', route => route.fulfill({body: bytes, contentType: 'application/pdf'}));
  const url = '/data/cache/incoming/3f2504e0-4f89-41d3-9a0c-0305e82c3301/From%20mail.pdf';
  await page.evaluate(address => {
    listeners.appUrlOpen({url: 'file:///data/databases/private.db'});
    for (let count = 0; count < 2; count++) listeners.appUrlOpen({url: 'file://' + address});
  }, url);
  await page.waitForFunction(() => PDFStudioBridge.ready && !PDFStudioBridge.busy);
  assert.equal(await page.evaluate(() => PDFStudioBridge.filename), 'From mail.pdf');
  assert.equal((await documentOf(page)).getPageCount(), 4);
  assert.match(await pageText(page), /Heading 1/);
  assert.equal(await page.evaluate(() => PDFStudioBridge.documentId), 1);
  clean(errors);
  await context.close();
});

test('the Android back button steps back, then leaves the app without closing it', async () => {
  const {page, context, errors, of} = await openPhone('android', await sample());
  await page.evaluate(() => listeners.backButton());
  assert.equal(await page.evaluate(() => document.querySelector('#pdf-app').hasAttribute('data-home')), true);
  assert.equal((await of('minimize')).length, 0);
  await page.evaluate(() => listeners.backButton());
  assert.equal((await of('minimize')).length, 1);
  assert.equal((await of('splash')).length, 1);
  clean(errors);
  await context.close();
});
});
