import {describe, test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {serve, launch, openApp, sample, settled, objects, pageText, documentOf, at, tool, openBytes, PHONE} from './helpers.mjs';

describe('on-page editing', {concurrency: 4}, () => {
let site, browser;
before(async () => { [site, browser] = await Promise.all([serve(), launch()]); });
after(async () => { await browser.close(); await site.close(); });
const run = (name, body, options, make = sample) => test(name, async () => {
  const app = await openApp(browser, site.app, await make(), options);
  try { await body(app.page, app); assert.deepEqual(app.errors.filter(text => !/Service Worker/.test(text)), []); } finally { await app.context.close(); }
});

run('text can be placed, moved, resized, restyled, reopened and undone', async page => {
  await tool(page, 'text');
  await page.mouse.click(...await at(page, 1, 200, 300));
  await page.keyboard.type('Hello Zürich');
  await page.keyboard.press('Escape');
  await settled(page);
  let [text] = await objects(page);
  assert.equal(text.text, 'Hello Zürich');
  assert.ok(text.saved);
  await page.mouse.move(...await at(page, 1, text.x + 20, text.y + 8));
  await page.mouse.down();
  await page.mouse.move(...await at(page, 1, text.x + 80, text.y + 68), {steps: 5});
  await page.mouse.up();
  await settled(page);
  const moved = (await objects(page))[0];
  assert.ok(Math.abs(moved.x - text.x - 60) < 7 && Math.abs(moved.y - text.y - 60) < 7, JSON.stringify([text, moved]));
  await page.click('#object-bar [aria-label="Larger"]');
  await settled(page);
  assert.equal((await objects(page))[0].size, text.size + 1);
  const doc = await documentOf(page);
  assert.equal(doc.getPage(0).node.Annots().size(), 1);
  await page.keyboard.press('Control+z');
  await settled(page);
  assert.equal((await objects(page))[0].size, text.size);
  await page.keyboard.press('Control+Shift+z');
  await settled(page);
  assert.equal((await objects(page))[0].size, text.size + 1);
  // A saved file opens with its objects still editable.
  await page.evaluate(() => { globalThis.confirm = () => true; return PDFStudioBridge.open(new File([PDFStudioBridge.data], 'again.pdf', {type: 'application/pdf'})); });
  await page.waitForFunction(() => PDFStudioEditor.objects.length === 1);
  assert.equal((await objects(page))[0].text, 'Hello Zürich');
  await page.waitForSelector('.obj');
  await page.locator('.obj').click();
  await page.keyboard.press('Delete');
  await settled(page);
  assert.equal((await documentOf(page)).getPage(0).node.Annots()?.size() || 0, 0);
});

run('drawing, shapes and marks are saved', async page => {
  await tool(page, 'ink');
  await page.mouse.move(...await at(page, 1, 100, 250));
  await page.mouse.down();
  await page.mouse.move(...await at(page, 1, 200, 290), {steps: 8});
  await page.mouse.up();
  await tool(page, 'shapes');
  await page.getByRole('menuitem', {name: 'Arrow'}).click();
  await page.mouse.move(...await at(page, 1, 300, 330));
  await page.mouse.down();
  await page.mouse.move(...await at(page, 1, 220, 390), {steps: 4});
  await page.mouse.up();
  await tool(page, 'marks');
  await page.getByRole('menuitem', {name: 'Tick'}).click();
  await page.mouse.click(...await at(page, 1, 400, 300));
  await settled(page);
  const list = await objects(page);
  assert.deepEqual(list.map(item => item.kind), ['ink', 'arrow', 'ink']);
  assert.ok(list.every(item => item.saved));
});

run('selected text can be highlighted and a highlight can be removed', async page => {
  await page.mouse.move(...await at(page, 1, 52, 137));
  await page.mouse.down();
  await page.mouse.move(...await at(page, 1, 150, 137), {steps: 6});
  await page.mouse.up();
  await page.locator('#text-bar').getByRole('button', {name: 'Highlight'}).click();
  await settled(page);
  assert.equal((await objects(page))[0].kind, 'highlight');
  await page.mouse.click(...await at(page, 1, 80, 137));
  await page.click('#object-bar [aria-label="Delete"]');
  await settled(page);
  assert.equal((await objects(page)).length, 0);
});

run('existing text is changed in the page itself', async page => {
  await tool(page, 'textedit');
  await page.getByRole('button', {name: 'Edit: The quick brown fox'}).first().click();
  await page.keyboard.type('The slow red fox');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('#status').textContent.startsWith('Text updated'));
  const text = await pageText(page);
  assert.match(text, /The slow red fox/);
  assert.doesNotMatch(text, /quick/);
  assert.match(text, /Heading 1/);
  await page.keyboard.press('Control+z');
  await settled(page);
  assert.match(await pageText(page), /quick brown/);
});

run('a signature is drawn and placed', async page => {
  await tool(page, 'sign');
  const pad = await page.locator('.pad-canvas').boundingBox();
  await page.mouse.move(pad.x + 60, pad.y + 90);
  await page.mouse.down();
  for (let i = 0; i < 20; i++) await page.mouse.move(pad.x + 60 + i * 10, pad.y + 90 + Math.sin(i / 2) * 30);
  await page.mouse.up();
  await page.getByRole('button', {name: 'Use signature'}).click();
  await page.waitForSelector('.obj-frame');
  await settled(page);
  assert.deepEqual((await objects(page)).map(item => [item.kind, item.saved]), [['image', true]]);
  // The signature is offered again next time.
  await tool(page, 'sign');
  await page.getByRole('button', {name: 'Use saved signature 1'}).click();
  await settled(page);
  assert.equal((await objects(page)).length, 2);
});

run('form fields are filled in on the page', async page => {
  await page.fill('input.field', 'Zoë');
  await page.locator('.field-check[role="checkbox"]').click();
  await page.locator('.field-check[role="radio"]').nth(1).click();
  await page.locator('select.field').selectOption('Germany');
  await page.evaluate(() => document.activeElement.blur());
  await settled(page);
  const form = (await documentOf(page)).getForm();
  assert.equal(form.getTextField('name').getText(), 'Zoë');
  assert.equal(form.getCheckBox('agree').isChecked(), true);
  assert.equal(form.getRadioGroup('size').getSelected(), 'large');
  assert.deepEqual(form.getDropdown('country').getSelected(), ['Germany']);
}, undefined, () => sample({form: true}));

run('phone: text is placed and moved by touch, and swiping over it scrolls', async (page, {context}) => {
  await tool(page, 'text');
  const spot = await at(page, 1, 200, 300);
  await page.touchscreen.tap(...spot);
  await page.keyboard.type('Tap');
  await page.touchscreen.tap(...await at(page, 1, 300, 600));
  await settled(page);
  const cdp = await context.newCDPSession(page);
  const swipe = async (from, to) => {
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x: from[0], y: from[1]}]});
    for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [{x: from[0] + (to[0] - from[0]) * i / 8, y: from[1] + (to[1] - from[1]) * i / 8}]});
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
    await page.waitForTimeout(150);
  };
  const [before] = await objects(page);
  const middle = () => at(page, 1, before.x + before.w / 2, before.y + before.h / 2);
  let [x, y] = await middle();
  await swipe([x, y], [x, y - 90]);
  assert.equal((await objects(page))[0].y, before.y, 'an unselected object stays put');
  assert.ok(await page.evaluate(() => document.querySelector('#paper').scrollTop) > 30, 'the page scrolled');
  // The flick coasts on, further on a slow machine, and can carry the text behind the top bar. Once it has
  // stopped, scroll the text back into view before tapping it.
  await page.evaluate(async () => {
    const paper = document.querySelector('#paper');
    for (let last = -1; last !== paper.scrollTop;) { last = paper.scrollTop; await new Promise(done => setTimeout(done, 300)); }
    paper.scrollTop = 40;
  });
  [x, y] = await middle();
  await page.touchscreen.tap(x, y);
  await page.waitForSelector('.obj-frame');
  await swipe([x, y], [x + 60, y + 60]);
  await settled(page);
  assert.ok((await objects(page))[0].y > before.y + 40, 'a selected object follows the finger');
}, PHONE);

run('selected text is redacted for good, and other objects stay in the copy', async page => {
  await tool(page, 'marks');
  await page.getByRole('menuitem', {name: 'Dot'}).click();
  await page.mouse.click(...await at(page, 1, 300, 300));
  await tool(page, 'select');
  await page.mouse.move(...await at(page, 1, 49, 137));
  await page.mouse.down();
  await page.mouse.move(...await at(page, 1, 190, 137), {steps: 6});
  await page.mouse.up();
  await page.locator('#text-bar').getByRole('button', {name: 'Redact'}).click();
  assert.equal(await page.locator('.page-regions span').count(), 1);
  // Draw a second one with the engine's own tool.
  await page.evaluate(() => { for (let node = document.querySelector('[data-tool="redact"]'); node; node = node.parentElement) if (node.tagName === 'DETAILS') node.open = true; document.querySelector('[data-tool="redact"]').click(); });
  await page.mouse.move(...await at(page, 1, 49, 60));
  await page.mouse.down();
  await page.mouse.move(...await at(page, 1, 200, 90), {steps: 5});
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelectorAll('.page-regions span').length === 2);
  page.on('dialog', dialog => dialog.accept());
  const download = page.waitForEvent('download');
  await page.evaluate(() => document.querySelector('[data-op="redact-export"]').click());
  const file = await readFile(await (await download).path());
  await page.evaluate(() => { globalThis.confirm = () => true; });
  await openBytes(page, file, 'redacted.pdf');
  assert.doesNotMatch(await pageText(page), /Heading|quick/);
  const colours = await page.evaluate(async () => {
    const {canvas, width} = await PDFStudioBridge.rasterPage(1, 1);
    const read = (x, y) => [...canvas.getContext('2d').getImageData(x * canvas.width / width, y * canvas.width / width, 1, 1).data].slice(0, 3);
    return {text: read(100, 137), heading: read(100, 75), dot: read(300, 300), paper: read(400, 500)};
  });
  assert.deepEqual([colours.text, colours.heading, colours.paper], [[0, 0, 0], [0, 0, 0], [255, 255, 255]]);
  assert.ok(colours.dot[0] < 100, JSON.stringify(colours.dot));
});

run('saving an earlier change waits until typing ends', async page => {
  await tool(page, 'note');
  await page.mouse.click(...await at(page, 1, 300, 200));
  await page.fill('#note-dialog textarea', 'Check this');
  await page.getByRole('button', {name: 'Done'}).click();
  await tool(page, 'text');
  await page.mouse.click(...await at(page, 1, 200, 300));
  await page.keyboard.type('Slowly typed', {delay: 120});
  await page.keyboard.press('Escape');
  await settled(page);
  assert.deepEqual((await objects(page)).map(({text, saved}) => [text, saved]), [['Check this', true], ['Slowly typed', true]]);
});

run('notes keep their text and turned pages keep things upright', async page => {
  await page.evaluate(async () => { const {lib, engine, data, change, run: queue} = PDFStudioBridge; await queue(async () => { const doc = await engine.open(data); doc.getPage(0).setRotation(lib.degrees(90)); await change(await doc.save()); }); });
  await page.waitForFunction(() => document.querySelector('.page-canvas').getBoundingClientRect().width > document.querySelector('.page-canvas').getBoundingClientRect().height);
  await tool(page, 'note');
  await page.mouse.click(...await at(page, 1, 300, 200));
  await page.fill('#note-dialog textarea', 'Check this');
  await page.getByRole('button', {name: 'Done'}).click();
  await tool(page, 'text');
  await page.mouse.click(...await at(page, 1, 400, 250));
  await page.keyboard.type('Upright');
  await page.keyboard.press('Escape');
  await settled(page);
  const [note, text] = await objects(page);
  assert.equal(note.text, 'Check this');
  const box = await page.locator('.obj[data-kind="text"]').boundingBox();
  assert.ok(box.width > box.height * 1.5, 'the text reads across the screen');
  assert.equal(text.r, 270);
});
});
