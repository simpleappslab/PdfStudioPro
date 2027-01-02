// The landing page: every link leads somewhere, it fits every screen and it follows the app's theme.
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {readdir} from 'node:fs/promises';
import {serve, launch, sample} from './helpers.mjs';
import {MAKER_SITE, pathOf, tasks, SITE} from '../../scripts/task-pages.mjs';

// The privacy policy and the terms are there once there is a support address.
const legal = (await readdir(process.env.SITE || '../note-studio-pro/pdf-site')).filter(name => ['privacy.html', 'terms.html', 'delete-account.html'].includes(name));
const paths = ['', ...tasks.map(pathOf), ...legal];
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
  for (const link of links.filter(link => !link.startsWith(site.url) && !legal.includes(path) && !link.startsWith('mailto:') && link !== MAKER_SITE)) assert.match(link, /^https:\/\/github\.com\/simpleappslab\/PdfStudioPro(\/|$)/);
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

const pdfFile = async () => ({name: 'Lease agreement.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await sample({pages: 3}))});
const opened = async page => {
  await page.waitForSelector('.page-canvas');
  return page.evaluate(async () => ({name: PDFStudioBridge.filename, pages: PDFStudioBridge.viewer.numPages, hash: location.hash,
    left: (await indexedDB.databases()).some(({name}) => name === 'pdfstudio-arrivals'), home: !document.querySelector('#home').hidden}));
};

test('a PDF chosen on the page opens in the editor, and nothing is sent or left behind', async () => {
  for (const options of [{viewport: {width: 1280, height: 800}}, {viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true}]) for (const button of ['.hero [data-choose]', 'footer [data-choose]']) {
    const {page, context, errors} = await open(options), sent = [];
    page.on('request', request => { if (request.method() !== 'GET') sent.push(request.url()); });
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click(button)]);
    await chooser.setFiles(await pdfFile());
    assert.deepEqual(await opened(page), {name: 'Lease agreement.pdf', pages: 3, hash: '', left: false, home: false});
    assert.deepEqual([errors, sent], [[], []]);
    await page.goBack();
    assert.equal(await page.locator(button).textContent(), 'Choose a PDF');
    await context.close();
  }
});

const drop = async (page, {name, mimeType, buffer}) => {
  const data = await page.evaluateHandle(([name, type, text]) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([Uint8Array.from(atob(text), letter => letter.charCodeAt(0))], name, {type}));
    return transfer;
  }, [name, mimeType, buffer.toString('base64')]);
  await page.dispatchEvent('#questions', 'dragover', {dataTransfer: data});
  assert.equal(await page.evaluate(() => document.documentElement.hasAttribute('data-drop')), true);
  await page.dispatchEvent('#questions', 'drop', {dataTransfer: data});
};

test('a PDF dropped anywhere opens, and other files get an answer', async () => {
  const {page, context, errors} = await open();
  await drop(page, {name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('a')});
  assert.match(await page.textContent('#choose-note'), /not a PDF/);
  await drop(page, {name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('a')});
  assert.match(await page.textContent('#choose-note'), /Turn photos into a PDF/);
  // The page scrolls up to the answer, smoothly.
  await page.waitForFunction(() => { const box = document.querySelector('#choose-note').getBoundingClientRect(); return box.top >= 0 && box.bottom <= innerHeight; });
  await drop(page, await pdfFile());
  assert.equal((await opened(page)).name, 'Lease agreement.pdf');
  assert.deepEqual(errors, []);
  await context.close();
});

test('without storage the page says what to do, and a lost file can be chosen again', async () => {
  const {page, context} = await open();
  await page.evaluate(() => { IDBFactory.prototype.open = () => { throw Error('blocked'); }; });
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.hero [data-choose]')]);
  await chooser.setFiles(await pdfFile());
  await page.waitForSelector('#choose-note a[href="app.html"]');
  await page.goto(site.url + 'app.html#file');
  await page.getByRole('button', {name: 'Choose it again'}).waitFor();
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
    await page.goto(site.url + pathOf(task));
    const head = await page.evaluate(() => ({title: document.title, description: document.querySelector('meta[name=description]').content, heading: document.querySelector('h1').textContent, canonical: document.querySelector('link[rel=canonical]').href, data: JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent)['@graph'], questions: [...document.querySelectorAll('.task-questions h3')].map(node => node.textContent)}));
    assert.equal(head.canonical, SITE + pathOf(task));
    assert.deepEqual(head.data.map(item => item['@type']), ['BreadcrumbList', 'FAQPage']);
    assert.deepEqual(head.data[1].mainEntity.map(item => item.name), head.questions);
    assert.ok(head.description.length <= 160, task.file + ' description is cut off in results');
    assert.ok(map.includes('<loc>' + SITE + pathOf(task) + '</loc>'));
    for (const key in seen) seen[key].add(head[key]);
  }
  for (const key in seen) assert.equal(seen[key].size, tasks.length, key + ' repeats');
  await context.close();
});

test('search engines may read everything and learn who makes the app', async () => {
  const {page, context} = await open();
  assert.match(await (await page.request.get(site.url + 'robots.txt')).text(), new RegExp('Allow: /\\n\\nSitemap: ' + SITE + 'sitemap.xml'));
  const {graph, questions} = await page.evaluate(() => ({graph: JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent)['@graph'],
    questions: [...document.querySelectorAll('details')].map(node => [node.querySelector('summary').textContent, node.querySelector('p').textContent])}));
  const find = type => graph.find(item => item['@type'] === type);
  assert.deepEqual(find('FAQPage').mainEntity.map(item => [item.name, item.acceptedAnswer.text]), questions);
  assert.equal(find('SoftwareApplication').publisher['@id'], find('Organization')['@id']);
  assert.equal(find('Organization').name, 'BriskScalar');
  assert.equal(find('Organization').url, MAKER_SITE);
  // Google's list of picture formats for search results has no SVG, so the front page offers a PNG as well.
  const icon = await page.evaluate(async () => {
    const image = new Image();
    image.src = document.querySelector('link[rel="icon"][type="image/png"]').href;
    await image.decode();
    return [image.naturalWidth, image.naturalHeight];
  });
  assert.deepEqual(icon, [192, 192]);
  const map = await (await page.request.get(site.url + 'sitemap.xml')).text();
  const listed = ['', ...tasks.map(pathOf), ...legal.filter(name => name !== 'delete-account.html').sort()];
  assert.deepEqual([...map.matchAll(/<loc>(.*?)<\/loc>/g)].map(([, address]) => address), listed.map(path => SITE + path));
  await context.close();
});

test('each job opens the app with its own tool after one press', async () => {
  const pdf = {name: 'a.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await sample())};
  const photo = {name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')};
  const shows = {compress: '#compression', export: '[data-op="jpg"]', word: '#pro-convert button', split: '#range', redact: '#redact-query', sign: '[data-tool-entry="signature"]'};
  for (const options of [{viewport: {width: 1280, height: 800}}, {viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true}]) for (const task of tasks) {
    const {page, context, errors} = await open(options, pathOf(task));
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.hero .button')]);
    await chooser.setFiles(task.tool === 'merge' ? [pdf, {...pdf, name: 'b.pdf'}] : task.tool === 'images' ? [photo] : pdf);
    await page.waitForSelector('.page-canvas');
    const pages = await page.evaluate(() => PDFStudioBridge.viewer.numPages);
    assert.equal(pages, {merge: 4, images: 1}[task.tool] || 2, task.file);
    if (shows[task.tool]) await page.locator(shows[task.tool]).first().waitFor({state: 'visible'});
    if (task.tool === 'redact') assert.equal(await page.inputValue('#intelligence-scope'), 'all');
    if (task.tool === 'edit') await page.getByRole('button', {name: 'Edit: The quick brown fox'}).first().waitFor();
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('a tool link opened in the app asks for the file there', async () => {
  const {page, context, errors} = await open({viewport: {width: 1280, height: 800}}, 'app.html');
  await context.addInitScript(() => { delete window.showOpenFilePicker; });
  for (const [tool, files] of [['merge', 2], ['compress', 1]]) {
    await page.goto('about:blank');
    await page.goto(site.url + 'app.html#tool=' + tool);
    const choose = page.locator('#action-sheet button').first();
    await choose.waitFor();
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), choose.click()]);
    const pdf = await pdfFile();
    await chooser.setFiles(files === 2 ? [pdf, {...pdf, name: 'b.pdf'}] : pdf);
    await page.waitForSelector('.page-canvas');
    assert.equal(await page.evaluate(() => PDFStudioBridge.viewer.numPages), files * 3);
  }
  assert.deepEqual(errors, []);
  await context.close();
});

test('a job page says what is wrong with the files before it opens the app', async () => {
  const pdf = await pdfFile(), picture = {name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('a')};
  for (const [path, files, answer] of [['merge-pdf', [pdf], /two or more/], ['merge-pdf', [pdf, picture], /Only PDFs/], ['jpg-to-pdf', [pdf], /JPG or PNG/], ['edit-pdf', [picture], /Turn photos into a PDF/]]) {
    const {page, context} = await open({}, path);
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.hero .button')]);
    await chooser.setFiles(chooser.isMultiple() ? files : files[0]);
    await page.waitForFunction(() => document.querySelector('#choose-note').textContent);
    assert.match(await page.textContent('#choose-note'), answer, path);
    await context.close();
  }
});
