// The landing page: every link leads somewhere, it fits every screen and it follows the app's theme.
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {serve, launch} from './helpers.mjs';

let site, browser;
before(async () => { [site, browser] = await Promise.all([serve(), launch()]); });
after(async () => { await browser.close(); await site.close(); });
async function open({theme, ...options} = {}, path = 'welcome.html') {
  const context = await browser.newContext({serviceWorkers: 'block', ...options});
  if (theme) await context.addInitScript(value => localStorage.setItem('pdfstudio.theme', JSON.stringify(value)), theme);
  const page = await context.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto(site.url + path);
  return {page, context, errors};
}

test('fits phones, tablets and computers, and all its pictures load', async () => {
  for (const width of [320, 390, 768, 1440]) {
    const {page, context, errors} = await open({viewport: {width, height: 800}});
    const state = await page.evaluate(async () => {
      for (const image of document.images) { image.loading = 'eager'; await image.decode(); }
      const wide = [...document.querySelectorAll('h1, h2, h3, p, li, dd, .button, summary, nav a')].filter(node => node.getClientRects().length && node.getBoundingClientRect().right > innerWidth + 1);
      return {wide: wide.map(node => node.textContent), scroll: document.documentElement.scrollWidth - innerWidth, markers: /\{\{|<!--/.test(document.documentElement.innerHTML)};
    });
    assert.deepEqual(state, {wide: [], scroll: 0, markers: false}, 'at ' + width);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('every link inside the site leads somewhere', async () => {
  const {page, context} = await open();
  const links = await page.evaluate(() => [...document.links].map(link => link.href));
  for (const link of new Set(links.filter(link => link.startsWith(site.url)))) {
    const url = new URL(link);
    assert.equal((await page.request.get(link)).status(), 200, link);
    if (url.pathname.endsWith('welcome.html')) assert.equal(await page.locator(url.hash).count(), 1, link);
  }
  for (const link of links.filter(link => !link.startsWith(site.url))) assert.match(link, /^https:\/\/github\.com\/simpleappslab\/PdfStudioPro(\/|$)/);
  await context.close();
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
  const {page, context} = await open({}, '');
  await page.click('.home-about a');
  await page.waitForURL(/welcome\.html/);
  await page.click('.hero-sample a');
  await page.waitForSelector('.page-canvas');
  assert.equal(await page.evaluate(() => location.hash), '');
  await context.close();
});
