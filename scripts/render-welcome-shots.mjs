// Takes the landing page's pictures from the real app, so they can be refreshed when the app changes.
// The share picture shows the packaged page, so package once more and run this again after changing the shots.
// Usage: SITE=<pdf-site> node scripts/render-welcome-shots.mjs   (needs Playwright and Python with Pillow)
import {execFileSync} from 'node:child_process';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {serve, launch, openApp, openBytes, at, tool, settled, lib} from '../tests/e2e/helpers.mjs';

const out = fileURLToPath(new URL('../ui/assets/welcome/', import.meta.url));
const raw = await mkdtemp(path.join(tmpdir(), 'shots-'));

/** A made-up rental agreement: something people really are sent as a PDF and asked to fill in and return. */
async function agreement() {
  const doc = await lib.PDFDocument.create();
  const regular = await doc.embedFont(lib.StandardFonts.Helvetica), bold = await doc.embedFont(lib.StandardFonts.HelveticaBold);
  const ink = lib.rgb(.1, .11, .2), soft = lib.rgb(.42, .44, .55);
  const sheet = () => doc.addPage([550, 690]);
  const page = sheet();
  const put = (on, text, x, y, size = 12, font = regular, color = ink) => on.drawText(text, {x, y, size, font, color});
  put(page, 'Rental agreement', 46, 620, 30, bold);
  put(page, '14 Harbour Lane, second floor', 46, 595, 13, regular, soft);
  const rows = [['Tenant', 'Maya Fernandes'], ['Landlord', 'Harbour Lane Homes'], ['Move-in date', '1 February 2027'], ['Monthly rent', '$1,250'], ['Deposit', '$2,500']];
  rows.forEach(([name, value], index) => {
    const y = 546 - index * 28;
    put(page, name, 46, y, 13, regular, soft);
    put(page, value, 190, y, 13, bold);
    page.drawLine({start: {x: 46, y: y - 9}, end: {x: 504, y: y - 9}, thickness: .6, color: lib.rgb(.86, .87, .92)});
  });
  ['Rent is due on the first day of each month.', 'The tenant may keep one small pet.', 'Either side can end this agreement with 60 days of notice.']
    .forEach((line, index) => put(page, line, 46, 396 - index * 22, 13));
  put(page, 'Signed by the tenant', 46, 306, 13, regular, soft);
  page.drawLine({start: {x: 46, y: 232}, end: {x: 300, y: 232}, thickness: 1, color: ink});
  put(page, 'Maya Fernandes', 46, 215, 12);
  for (const [title, lines] of [['House rules', 9], ['Inventory', 12], ['Meter readings', 6], ['Contacts', 7], ['Floor plan', 5]]) {
    const next = sheet();
    put(next, title, 46, 612, 26, bold);
    for (let row = 0; row < lines; row++) next.drawRectangle({x: 46, y: 560 - row * 34, width: 250 + (row * 67) % 200, height: 9, color: lib.rgb(.88, .89, .94)});
  }
  return doc.save();
}

/** A written name, drawn as a person would with a finger. */
const STROKES = [[[0, 62], [10, 8], [26, 48], [44, 4], [50, 60], [62, 40], [74, 32], [68, 56], [84, 34], [88, 56], [100, 34], [108, 58], [124, 30], [112, 84], [98, 88], [128, 48], [142, 34], [138, 56], [156, 36], [164, 54], [186, 44]], [[204, 6], [200, 62]], [[196, 10], [238, 4]], [[200, 34], [228, 30]], [[238, 44], [250, 34], [250, 56], [262, 34], [268, 54], [284, 36], [292, 54], [322, 40]]];
async function sign(page) {
  await page.evaluate(() => void PDFStudioEditor.sign());
  await page.waitForSelector('.pad-canvas', {state: 'visible'});
  await page.waitForTimeout(300);
  const pad = await page.locator('.pad-canvas').boundingBox();
  const scale = Math.min((pad.width - 60) / 322, 1.25), left = pad.x + (pad.width - 322 * scale) / 2, top = pad.y + (pad.height - 90 * scale) / 2;
  for (const stroke of STROKES) {
    const points = stroke.map(([x, y]) => [left + x * scale, top + y * scale]);
    await page.mouse.move(...points[0]);
    await page.mouse.down();
    for (let i = 1; i < points.length; i++) {
      const [a, b, c, d] = [points[i - 2] || points[i - 1], points[i - 1], points[i], points[i + 1] || points[i]];
      for (let t = .125; t <= 1; t += .125) await page.mouse.move(...[0, 1].map(k => .5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3)));
    }
    await page.mouse.up();
  }
  await page.getByRole('button', {name: 'Use signature'}).click();
  await page.waitForSelector('.obj-frame');
  await settled(page);
  // Moves it onto the line it belongs to.
  const [item] = await page.evaluate(() => PDFStudioEditor.objects.filter(({kind}) => kind === 'image').map(({x, y, w, h}) => ({x, y, w, h})));
  await page.mouse.move(...await at(page, 1, item.x + item.w / 2, item.y + item.h / 2));
  await page.mouse.down();
  await page.mouse.move(...await at(page, 1, 56 + item.w / 2, 462 - item.h / 2), {steps: 8});
  await page.mouse.up();
  await settled(page);
}
async function highlight(page) {
  await page.mouse.move(...await at(page, 1, 47, 334));
  await page.mouse.down();
  await page.mouse.move(...await at(page, 1, 384, 334), {steps: 8});
  await page.mouse.up();
  await page.locator('#text-bar').getByRole('button', {name: 'Highlight'}).click();
  await settled(page);
}
const closer = async page => { await page.locator('#zoom').selectOption('1'); await page.waitForTimeout(600); await page.evaluate(() => { document.querySelector('#paper').scrollTo(24, 0); }); await page.waitForTimeout(400); };
const calm = page => page.evaluate(() => { getSelection().removeAllRanges(); document.activeElement?.blur(); });

const site = await serve(), browser = await launch(), bytes = await agreement(), name = 'Rental agreement.pdf';
const DESKTOP = {viewport: {width: 1280, height: 820}, deviceScaleFactor: 2, serviceWorkers: 'block'};
const PHONE = {viewport: {width: 390, height: 780}, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block'};
async function shot(file, options, act) {
  const {page, context} = await openApp(browser, site.url, null, options);
  await openBytes(page, bytes, name);
  await page.waitForTimeout(500);
  await act(page);
  await page.waitForTimeout(4500);
  await page.screenshot({path: path.join(raw, file + '.png')});
  await context.close();
}
await Promise.all([
  shot('editor', DESKTOP, async page => { await highlight(page); await sign(page); await tool(page, 'select'); await page.mouse.click(...await at(page, 1, 420, 440)); await calm(page); await page.evaluate(() => { document.querySelector('#paper').scrollTop = 0; }); }),
  shot('sign', PHONE, async page => { await closer(page); await sign(page); await page.touchscreen.tap(...await at(page, 1, 300, 380)); await calm(page); await page.evaluate(() => document.querySelector('#paper').scrollTo(24, 185)); }),
  shot('edit', PHONE, async page => { await closer(page); await tool(page, 'textedit'); await page.getByRole('button', {name: 'Edit: $1,250'}).first().click(); await page.keyboard.type('$1,190'); }),
  shot('pages', PHONE, async page => { await page.evaluate(() => PDFStudioOrganizer.open()); }),
]);
// The picture shown when someone shares the link: the top of the landing page itself.
const share = await browser.newPage({viewport: {width: 1200, height: 630}});
await share.goto(site.url + 'welcome.html');
await share.waitForTimeout(500);
await share.screenshot({path: path.join(raw, 'share.png')});
await browser.close();
await site.close();
execFileSync('python3', ['-c', `
import sys, os
from PIL import Image
raw, out = sys.argv[1:]
for name in sorted(os.listdir(raw)):
    image = Image.open(os.path.join(raw, name)).convert('RGB')
    if name == 'share.png': image.save(os.path.join(out, 'share.jpg'), quality=86)
    else: image.save(os.path.join(out, name.replace('.png', '.webp')), quality=82, method=6)
    print(name, image.size)
`, raw, out], {stdio: 'inherit'});
