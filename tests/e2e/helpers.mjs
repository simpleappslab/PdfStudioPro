// Drives the packaged site in Chromium. Set SITE to the folder scripts/package-pdf-site.mjs wrote.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
import * as lib from 'pdf-lib';

const {chromium} = createRequire(import.meta.url)('playwright');
export const root = path.resolve(process.env.SITE || '../note-studio-pro/pdf-site');
const TYPES = {html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', wasm: 'application/wasm', svg: 'image/svg+xml', png: 'image/png', webmanifest: 'application/manifest+json'};
export {lib};

export async function serve(folder = root) {
  const server = createServer(async (request, response) => {
    const name = decodeURIComponent(new URL(request.url, 'http://x').pathname).replace(/\/$/, '/index.html');
    const file = path.join(folder, name);
    try {
      if (!file.startsWith(folder)) throw Error('outside');
      // Like GitHub Pages, /edit-pdf is the file edit-pdf.html.
      const body = await readFile(file).catch(error => path.extname(file) ? Promise.reject(error) : readFile(file + '.html'));
      response.writeHead(200, {'content-type': TYPES[path.extname(file).slice(1) || 'html'] || 'application/octet-stream'}).end(body);
    } catch { response.writeHead(404).end(); }
  });
  await new Promise(resolve => server.listen(0, 'localhost', resolve));
  const url = 'http://localhost:' + server.address().port + '/';
  return {url, app: url + 'app.html', close: () => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); })};
}
// BROWSER runs the same tests in another Chromium, such as the older one a phone app is given.
export const launch = () => chromium.launch(process.env.BROWSER ? {executablePath: process.env.BROWSER, args: ['--no-sandbox', '--headless=new', '--disable-gpu']} : {});

export const DESKTOP = {viewport: {width: 1440, height: 900}, serviceWorkers: 'block'};
export const PHONE = {viewport: {width: 390, height: 844}, deviceScaleFactor: 2, hasTouch: true, isMobile: true, serviceWorkers: 'block'};

/** Opens the app on a document and collects page errors, which every test checks at the end. */
export async function openApp(browser, url, bytes, options = DESKTOP) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.stack));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto(url);
  await page.waitForFunction(() => globalThis.PDFStudioEditor && globalThis.PDFStudioOrganizer);
  if (bytes) await openBytes(page, bytes);
  return {context, page, errors};
}
export async function openBytes(page, bytes, name = 'test.pdf') {
  await page.evaluate(([data, fileName]) => PDFStudioBridge.open(new File([Uint8Array.from(atob(data), char => char.charCodeAt(0))], fileName, {type: 'application/pdf'})), [Buffer.from(bytes).toString('base64'), name]);
  await page.waitForSelector('.page-canvas');
  await page.waitForFunction(() => !PDFStudioBridge.busy);
}
/** Waits until every edit is in the document. */
export async function settled(page) {
  await page.waitForFunction(() => !PDFStudioBridge.busy && !PDFStudioEditor.hasPending(), null, {timeout: 15000});
}
export const documentOf = async page => lib.PDFDocument.load(Buffer.from(await page.evaluate(() => {
  let text = '';
  for (let i = 0; i < PDFStudioBridge.data.length; i += 30000) text += String.fromCharCode(...PDFStudioBridge.data.subarray(i, i + 30000));
  return btoa(text);
}), 'base64'));
export const objects = page => page.evaluate(() => PDFStudioEditor.objects.map(({kind, x, y, w, h, r, text, ref, size, page: index}) => ({kind, x, y, w, h, r, text, size, page: index, saved: Boolean(ref)})));
export const pageText = (page, index = 1) => page.evaluate(async number => (await (await PDFStudioBridge.viewer.getPage(number)).getTextContent()).items.map(item => item.str).join(' '), index);
/** Screen position of a point on a page, in points from its top left corner as shown. */
export const at = (page, index, x, y) => page.evaluate(([number, px, py]) => {
  const node = document.querySelector(`.reader-page[data-page="${number}"]`), box = node.getBoundingClientRect();
  const zoom = Number(getComputedStyle(node).getPropertyValue('--zoom'));
  return [box.left + px * zoom, box.top + py * zoom];
}, [index, x, y]);
/** Picks an editing tool. Phones show the strip only while marking up, so there the tool is set directly. */
export async function tool(page, name) {
  const button = page.locator(`[data-edit-tool="${name}"]`);
  if (await button.isVisible()) await button.click(); else await page.evaluate(id => PDFStudioEditor.setTool(id), name);
}

export async function sample({form = false, pages = 2} = {}) {
  const doc = await lib.PDFDocument.create();
  const font = await doc.embedFont(lib.StandardFonts.Helvetica);
  for (let index = 1; index <= pages; index++) {
    const page = doc.addPage([595, 842]);
    page.drawText('Heading ' + index, {x: 50, y: 760, size: 24, font});
    page.drawText('The quick brown fox', {x: 50, y: 700, size: 14, font});
  }
  if (form) {
    const page = doc.getPage(0), fields = doc.getForm();
    fields.createTextField('name').addToPage(page, {x: 50, y: 600, width: 220, height: 24});
    fields.createCheckBox('agree').addToPage(page, {x: 50, y: 560, width: 16, height: 16});
    const size = fields.createRadioGroup('size');
    size.addOptionToPage('small', page, {x: 50, y: 520, width: 16, height: 16});
    size.addOptionToPage('large', page, {x: 90, y: 520, width: 16, height: 16});
    const country = fields.createDropdown('country');
    country.setOptions(['India', 'Germany']);
    country.addToPage(page, {x: 50, y: 480, width: 120, height: 22});
  }
  return doc.save();
}
