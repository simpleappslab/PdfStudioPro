import {describe, test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {serve, launch, openApp, openBytes, sample, settled, objects, documentOf, at, tool, DESKTOP, PHONE} from './helpers.mjs';

describe('app', {concurrency: 4}, () => {
let site, browser;
before(async () => { [site, browser] = await Promise.all([serve(), launch()]); });
after(async () => { await browser.close(); await site?.close(); });
const clean = errors => assert.deepEqual(errors.filter(text => !/Service Worker|ERR_CONNECTION_REFUSED/.test(text)), []);

test('scrolling follows the page, search jumps to a match and zoom keeps the place', async () => {
  const {page, context, errors} = await openApp(browser, site.app, await sample({pages: 12}));
  await page.fill('#page-number', '9');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => PDFStudioBridge.page === 9 && document.querySelector('.reader-page[data-page="9"] .page-canvas'));
  // A jump to the end, as from the scroll bar, updates the page number too.
  await page.mouse.move(700, 500);
  await page.mouse.wheel(0, 60000);
  await page.waitForFunction(() => PDFStudioBridge.page === 12);
  await page.fill('#search', 'heading 4');
  await page.waitForFunction(() => document.querySelector('.page-finds [data-active]') && PDFStudioBridge.page === 4);
  await page.click('#zoom-in');
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => PDFStudioBridge.page), 4);
  // Only pages near the screen hold a canvas.
  assert.ok(await page.locator('.page-canvas').count() < 8);
  clean(errors);
  await context.close();
});

for (const [name, options] of [['desktop', DESKTOP], ['phone', PHONE]]) test('organizer reorders, duplicates and deletes: ' + name, async () => {
  const {page, context, errors} = await openApp(browser, site.app, await sample({pages: 3}), options);
  await page.evaluate(() => PDFStudioOrganizer.open());
  await page.waitForSelector('.organizer-sheet canvas');
  const cells = page.locator('.organizer-page');
  await cells.nth(0).focus();
  await page.keyboard.press('Alt+ArrowRight');
  await page.click('[data-action="copy"]');
  await page.click('[data-action="rotate"]');
  await cells.nth(2).click();
  await cells.nth(0).click();
  await page.click('[data-action="trash"]');
  await page.getByRole('button', {name: 'Apply', exact: true}).click();
  await page.waitForFunction(() => PDFStudioBridge.viewer.numPages === 3 && !PDFStudioBridge.busy);
  await settled(page);
  const text = await page.evaluate(async () => Promise.all([1, 2, 3].map(async index => (await (await PDFStudioBridge.viewer.getPage(index)).getTextContent()).items[0].str)));
  assert.deepEqual(text, ['Heading 1', 'Heading 1', 'Heading 3']);
  assert.deepEqual((await documentOf(page)).getPages().map(item => item.getRotation().angle), [0, 90, 0]);
  clean(errors);
  await context.close();
});

test('while nothing is for sale, Pro tools work without a limit and no price shows', async () => {
  const {page, context, errors} = await openApp(browser, site.app, await sample());
  assert.equal(await page.locator('#pro-upgrade, .pro-badge, #pro-dialog').count(), 0);
  assert.doesNotMatch(await page.locator('#pro-tools').textContent(), /Pro\b/);
  for (let use = 1; use <= 5; use++) {
    await page.evaluate(() => [...document.querySelectorAll('#pro-pages button')].find(button => button.textContent === 'Insert blank').click());
    await page.waitForFunction(count => !PDFStudioBridge.busy && PDFStudioBridge.viewer.numPages === count, 2 + use);
  }
  await page.keyboard.press('Control+k');
  await page.fill('#command-palette input', 'pro plans');
  assert.equal(await page.getByRole('option', {name: 'See Pro plans'}).count(), 0);
  clean(errors);
  await context.close();
});

test('unsaved work is offered again after a crash, but not for a tab that is still open', async () => {
  const {page, context, errors} = await openApp(browser, site.app, await sample());
  await tool(page, 'text');
  await page.mouse.click(...await at(page, 1, 200, 300));
  await page.keyboard.type('Do not lose me');
  await page.keyboard.press('Escape');
  await settled(page);
  await page.waitForTimeout(2200);
  const second = await context.newPage();
  await second.goto(site.app);
  await second.waitForTimeout(800);
  assert.equal(await second.locator('.notice').count(), 0);
  await page.close({runBeforeUnload: false});
  await second.reload();
  await second.getByRole('button', {name: 'Restore'}).click();
  await second.waitForFunction(() => PDFStudioEditor.objects.length === 1);
  assert.equal((await objects(second))[0].text, 'Do not lose me');
  clean(errors);
  await context.close();
});

test('every button in the phone dock responds on Home with no PDF open', async () => {
  const context = await browser.newContext(PHONE);
  // iPhones have no file system picker, so the app falls back to a file input there.
  await context.addInitScript(() => { delete window.showOpenFilePicker; });
  const page = await context.newPage();
  await page.goto(site.app);
  const dock = page.locator('.workspace-rail button:visible');
  await dock.first().waitFor();
  assert.deepEqual(await dock.allInnerTexts(), ['Home', 'Open', 'Scan', 'Search']);
  const press = name => page.locator('.workspace-rail').getByRole('button', {name, exact: true}).tap();
  await Promise.all([page.waitForEvent('filechooser'), press('Open')]);
  await press('Scan');
  await page.locator('#scanner').waitFor();
  await page.getByRole('button', {name: 'Close scanner'}).tap();
  await press('Search');
  await page.locator('#command-palette').waitFor();
  await page.getByRole('button', {name: 'Cancel', exact: true}).tap();
  await page.setViewportSize({width: 390, height: 420});
  await page.evaluate(() => document.getElementById('home').scrollTo(0, 9999));
  assert.ok(await page.evaluate(() => document.getElementById('home').scrollTop > 0));
  await press('Home');
  await page.waitForFunction(() => document.getElementById('home').scrollTop === 0);
  // Themes are chosen from the top bar only.
  await page.locator('#theme').tap();
  await page.getByRole('menuitemradio', {name: /Ocean/}).tap();
  assert.equal(await page.evaluate(() => document.body.dataset.theme), 'ocean');
  assert.equal(await page.locator('#home [data-theme-choice]').count(), 0);
  await context.close();
});

test('printing prepares every page and cleans up', async () => {
  const {page, context, errors} = await openApp(browser, site.app, await sample());
  await page.evaluate(() => { globalThis.print = () => { globalThis.printed = document.querySelectorAll('#print-sheet img').length; dispatchEvent(new Event('afterprint')); }; return PDFStudioPrint(); });
  assert.deepEqual(await page.evaluate(() => [globalThis.printed, document.querySelectorAll('#print-sheet').length]), [2, 0]);
  clean(errors);
  await context.close();
});

test('works offline after the first visit', async () => {
  const own = await serve();
  const {page, context, errors} = await openApp(browser, own.app, null, {viewport: {width: 1200, height: 800}});
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await own.close();
  await page.reload();
  await page.waitForFunction(() => globalThis.PDFStudioEditor);
  // The front page is not kept, so the app opens there instead.
  await page.goto(own.url);
  await page.waitForFunction(() => globalThis.PDFStudioEditor);
  await openBytes(page, await sample());
  await tool(page, 'textedit');
  await page.waitForSelector('.edit-line');
  clean(errors);
  await context.close();
});
});
