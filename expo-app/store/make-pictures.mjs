// Makes the store pictures from the real app. Usage, from expo-app/, after `npm run export:web`:
//   node store/make-pictures.mjs <folder>
import {mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';

import {app, launchWith, receiptPhoto, serve} from '../tests/e2e/helpers.mjs';

const out = path.resolve(process.argv[2] ?? 'store/pictures');
// Sizes the stores ask for, as the width and height of a screen and its pixel ratio.
const SCREENS = {
  'iphone-6.9': {width: 440, height: 956, scale: 3},
  'ipad-13': {width: 1032, height: 1376, scale: 2},
  'android-phone': {width: 432, height: 864, scale: 2.5},
};
const CAPTIONS = {
  '1-files': 'Every PDF in one calm place',
  '2-mark-up': 'Highlight, draw and write',
  '3-sign': 'Sign with your finger',
  '4-scan': 'Turn paper into a PDF',
  '5-tools': 'Join, lock, black out and more',
  '6-settings': 'Your files stay with you',
};
const font = await readFile(path.join(app, 'node_modules/@expo-google-fonts/noto-sans-devanagari/400Regular/NotoSansDevanagari_400Regular.ttf'), 'base64');
const icon = await readFile(path.join(app, 'assets/icon.png'), 'base64');
const css = `@font-face { font-family: Hindi; src: url(data:font/ttf;base64,${font}) } * { box-sizing: border-box } body { margin: 0; font-family: Inter, "Liberation Sans", Hindi, sans-serif }`;

const PAPERS = {
  'Notes in Hindi': `<h1>किराया समझौता</h1>${'<p>यह समझौता मकान मालिक और किराएदार के बीच है। किराया हर महीने की पाँच तारीख तक देना होगा।</p>'.repeat(5)}`,
  'Application form': `<h1>Application form</h1>${['Full name', 'Address', 'Phone', 'Date of birth', 'Occupation'].map(name => `<p>${name}</p><div style="height: 40px; border: 1px solid #888"></div>`).join('')}`,
  'Lease agreement': `<h1>Lease agreement</h1><p>This lease is made between the landlord and the tenant for the home at 12 Garden Road.</p><p>The rent is 18,000 a month, paid by the fifth day of each month.</p><p>The deposit remains with the landlord until the lease ends, and is paid back within thirty days.</p><p>The tenant keeps the home clean and tells the landlord about any repair it needs.</p><p>Either side may end the lease with sixty days of written notice.</p><p style="margin-top: 96px">Tenant's signature</p><div style="width: 320px; border-bottom: 1px solid #444"></div>`,
};

const work = path.join(tmpdir(), 'store-pictures');
await mkdir(work, {recursive: true});
await mkdir(out, {recursive: true});
const plain = await launchWith();
const photo = await receiptPhoto(plain);
const papers = {};
for (const [name, html] of Object.entries(PAPERS)) {
  const page = await plain.newPage();
  await page.setContent(`<style>${css} body { padding: 32px; font-size: 20px; line-height: 1.6 } h1 { font-size: 36px }</style>${html}`);
  papers[name] = await page.pdf({format: 'A4', printBackground: true});
  await page.close();
}
await writeFile(path.join(work, 'receipt.png'), photo);
// The pretend camera looks at the receipt. The web version shows it mirrored, so it goes in mirrored.
execFileSync('python3', ['-c', `
from PIL import Image, ImageOps
paper = ImageOps.mirror(Image.open('receipt.png').convert('RGB'))
for name, width, height in (('tall', 720, 1560), ('wide', 1080, 1440)):
    sheet = ImageOps.contain(paper, (width, height))
    frame = Image.new('RGB', (width, height), paper.getpixel((2, 2)))
    frame.paste(sheet, ((width - sheet.width) // 2, (height - sheet.height) // 2))
    frame.save('frame.jpg', quality=92)
    open(name + '.mjpeg', 'wb').write(open('frame.jpg', 'rb').read() * 30)
`], {cwd: work});

const site = await serve(path.join(app, 'dist/web'));
for (const [screen, {width, height, scale}] of Object.entries(SCREENS)) {
  const wide = width > 700;
  const browser = await launchWith('--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${path.join(work, wide ? 'wide' : 'tall')}.mjpeg`);
  // The app is shown inside a frame under its caption, so it is taken at a slightly smaller size.
  const head = Math.round(height * .16);
  const view = {width: Math.round(width * (wide ? .82 : .88)), height: height - head};
  const context = await browser.newContext({viewport: view, deviceScaleFactor: scale, hasTouch: true, isMobile: true, permissions: ['camera']});
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const button = name => page.getByRole('button', {name}).last();
  const wait = time => page.waitForTimeout(time);
  const shots = {};
  const shot = async name => { await wait(1200); shots[name] = await page.screenshot(); };

  for (const [name, buffer] of Object.entries(papers)) {
    await page.goto(site.url);
    const chooser = page.waitForEvent('filechooser');
    await button(/^(Open|Add)/).click();
    await button(/^From this/).click();
    await (await chooser).setFiles({name: `${name}.pdf`, mimeType: 'application/pdf', buffer});
    await page.getByTestId('page-1').waitFor();
  }
  await wait(1000);
  await button(/^Highlight$/).click();
  let paper = await page.getByTestId('page-1').last().boundingBox();
  const at = (x, y) => [paper.x + paper.width * x, paper.y + paper.height * y];
  await page.touchscreen.tap(...at(.3, .235));
  await wait(1500);
  await shot('2-mark-up');
  await button(/^Sign$/).click();
  await button(/^Draw your signature$/).click();
  await wait(600);
  const pad = await page.getByTestId('signature-pad').boundingBox();
  const middle = pad.x + pad.width / 2 - 112;
  await page.mouse.move(middle, pad.y + 120);
  await page.mouse.down();
  for (let i = 0; i < 70; i++) await page.mouse.move(middle + i * 3.2 + Math.sin(i / 2.6) * 12, pad.y + 110 - Math.cos(i / 2.6) * (34 - i * .35));
  await page.mouse.up();
  await button(/^Use this signature$/).click();
  await wait(700);
  paper = await page.getByTestId('page-1').last().boundingBox();
  await page.touchscreen.tap(...at(.25, .56));
  await shot('3-sign');
  await page.goto(site.url);
  await wait(1200);
  await shot('1-files');
  await page.goto(`${site.url}/scan`);
  await wait(2500);
  await shot('4-scan');
  await page.goto(`${site.url}/tools`);
  await shot('5-tools');
  await page.goto(`${site.url}/settings`);
  await shot('6-settings');

  const poster = await browser.newPage({viewport: {width, height}, deviceScaleFactor: scale});
  for (const [name, caption] of Object.entries(CAPTIONS)) {
    await poster.setContent(`<style>${css}
      body { height: ${height}px; overflow: hidden; background: #1b2a6b; display: flex; flex-direction: column; align-items: center }
      h1 { height: ${head}px; margin: 0; display: flex; align-items: center; text-align: center; padding: 0 24px; color: #fff; font-size: ${Math.round(width * (wide ? .05 : .074))}px; line-height: 1.15; letter-spacing: -.02em; text-wrap: balance }
      img { display: block; width: ${view.width}px; height: ${view.height}px; border-radius: ${wide ? 32 : 40}px ${wide ? 32 : 40}px 0 0; box-shadow: 0 16px 64px rgb(0 0 0 / .4) }
    </style><h1>${caption}</h1><img src="data:image/png;base64,${shots[name].toString('base64')}">`);
    await poster.waitForFunction(() => document.images[0].complete);
    await mkdir(path.join(out, screen), {recursive: true});
    // JPEG has no see-through parts, which Apple refuses.
    await poster.screenshot({path: path.join(out, screen, `${name}.jpg`), type: 'jpeg', quality: 92});
  }
  await browser.close();
}
site.close();

const banner = await plain.newPage({viewport: {width: 1024, height: 500}});
await banner.setContent(`<style>${css} body { height: 500px; background: #1b2a6b; color: #fff; display: flex; align-items: center; gap: 48px; padding: 0 96px } img { width: 192px; border-radius: 40px } h1 { margin: 0; font-size: 64px; line-height: 1.1; letter-spacing: -.02em } p { margin: 16px 0 0; font-size: 28px; line-height: 1.5; color: #c9d4e5 }</style>
  <img src="data:image/png;base64,${icon}"><div><h1>PDF Studio Pro</h1><p>Scan, sign and mark up PDFs on your phone</p></div>`);
await banner.screenshot({path: path.join(out, 'google-play-banner.jpg'), type: 'jpeg', quality: 94});
const square = await plain.newPage({viewport: {width: 512, height: 512}});
await square.setContent(`<style>${css} img { display: block; width: 512px }</style><img src="data:image/png;base64,${icon}">`);
await square.screenshot({path: path.join(out, 'google-play-icon.png')});
await plain.close();
await rm(work, {recursive: true});
