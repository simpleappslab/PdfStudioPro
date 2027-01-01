// The landing page: every link leads somewhere, it fits every screen and it follows the app's theme.
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {readdir} from 'node:fs/promises';
import {serve, launch, sample} from './helpers.mjs';
import {tasks, SITE} from '../../scripts/task-pages.mjs';

// The privacy policy and the terms are there once the owner's details are filled in.
const legal = (await readdir(process.env.SITE || '../note-studio-pro/pdf-site')).filter(name => ['privacy.html', 'terms.html'].includes(name));
const paths = ['', ...tasks.map(task => task.file), ...legal];
let site, browser;
before(async () => { [site, browser] = await Promise.all([serve(), launch()]); });
after(async () => { await browser.close(); await site.close(); });
async function open({theme, ...options} = {}, path = '') {
  const context = await browser.newContext({serviceWorkers: 'block', ...options});
  if (theme) await context.addInitScript(value => localStorage.setItem('pdfstudio.theme', JSON.stringify(value)), theme);
  const page = await context.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto(site.url + path);
  return {page, context, errors};
}

test('fits phones, tablets and computers, and all its pictures load', async () => {
  for (const width of [320, 390, 768, 1440]) for (const path of paths) {
    const {page, context, errors} = await open({viewport: {width, height: 800}}, path);
    const state = await page.evaluate(async () => {
      for (const image of document.images) { image.loading = 'eager'; await image.decode(); }
      const wide = [...document.querySelectorAll('h1, h2, h3, p, li, dd, .button, summary, nav a')].filter(node => node.getClientRects().length && node.getBoundingClientRect().right > innerWidth + 1);
      return {wide: wide.map(node => node.textContent), scroll: document.documentElement.scrollWidth - innerWidth, markers: /\{\{|<!--/.test(document.documentElement.innerHTML)};
    });
    assert.deepEqual(state, {wide: [], scroll: 0, markers: false}, path + ' at ' + width);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('every link inside the site leads somewhere', async () => {
  for (const path of paths) {
  const {page, context} = await open({}, path);
  const links = await page.evaluate(() => [...document.links].map(link => link.href));
  for (const link of new Set(links.filter(link => link.startsWith(site.url)))) {
    const url = new URL(link);
    assert.equal((await page.request.get(link)).status(), 200, link);
    if (url.pathname === new URL(path, site.url).pathname && url.hash) assert.equal(await page.locator(url.hash).count(), 1, link);
  }
  for (const link of links.filter(link => !link.startsWith(site.url) && !legal.includes(path))) assert.match(link, /^https:\/\/github\.com\/simpleappslab\/PdfStudioPro(\/|$)/);
  await context.close();
  }
});

test('names the visitor\'s own device first and keeps the theme chosen in the app', async () => {
  const agents = {
    android: 'Mozilla/5.0 (Linux; Android 14; Pixel 6) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36',
    iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
    computer: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36',
  };
  for (const [device, userAgent] of Object.entries(agents)) {
    const {page, context} = await open({userAgent, theme: 'contrast'});
    assert.equal(await page.locator('.devices > section').first().getAttribute('id'), 'get-' + device);
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(0, 0, 0)');
    await context.close();
  }
});

test('the app links here, and the sample link opens the sample', async () => {
  const {page, context} = await open({}, 'app.html');
  await page.click('.home-about a');
  await page.waitForURL(site.url);
  await page.click('.hero-sample a');
  await page.waitForSelector('.page-canvas');
  assert.equal(await page.evaluate(() => location.hash), '');
  await context.close();
});

test('the old address of this page leads here', async () => {
  const {page, context} = await open({}, 'welcome.html');
  await page.waitForURL(site.url);
  await context.close();
});

test('each job has its own title, words and address, and all are in the sitemap', async () => {
  const {page, context} = await open();
  const map = await (await page.request.get(site.url + 'sitemap.xml')).text();
  const seen = {title: new Set(), description: new Set(), heading: new Set()};
  for (const task of tasks) {
    await page.goto(site.url + task.file);
    const head = await page.evaluate(() => ({title: document.title, description: document.querySelector('meta[name=description]').content, heading: document.querySelector('h1').textContent, canonical: document.querySelector('link[rel=canonical]').href, data: JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent)['@type']}));
    assert.equal(head.canonical, SITE + task.file);
    assert.equal(head.data, 'BreadcrumbList');
    assert.ok(head.description.length <= 160, task.file + ' description is cut off in results');
    assert.ok(map.includes('<loc>' + SITE + task.file + '</loc>'));
    for (const key in seen) seen[key].add(head[key]);
  }
  for (const key in seen) assert.equal(seen[key].size, tasks.length, key + ' repeats');
  await context.close();
});

test('each job opens the app with its own tool after one press', async () => {
  const pdf = {name: 'a.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await sample())};
  const photo = {name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')};
  const shows = {compress: '#compression', export: '[data-op="jpg"]', word: '#pro-convert button', split: '#range', sign: '[data-tool-entry="signature"]'};
  for (const options of [{viewport: {width: 1280, height: 800}}, {viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true}]) for (const task of tasks) {
    const {page, context, errors} = await open(options, task.file);
    // Chromium's own picker cannot be driven, so this uses the one Safari and phones have.
    await context.addInitScript(() => { delete window.showOpenFilePicker; });
    await page.click('.hero .button');
    const choose = page.locator('#action-sheet button').first();
    await choose.waitFor();
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), choose.click()]);
    await chooser.setFiles(task.tool === 'merge' ? [pdf, {...pdf, name: 'b.pdf'}] : task.tool === 'images' ? [photo] : pdf);
    await page.waitForSelector('.page-canvas');
    const pages = await page.evaluate(() => PDFStudioBridge.viewer.numPages);
    assert.equal(pages, {merge: 4, images: 1}[task.tool] || 2, task.file);
    if (shows[task.tool]) await page.locator(shows[task.tool]).first().waitFor({state: 'visible'});
    if (task.tool === 'edit') await page.getByRole('button', {name: 'Edit: The quick brown fox'}).first().waitFor();
    assert.deepEqual(errors, []);
    await context.close();
  }
});
