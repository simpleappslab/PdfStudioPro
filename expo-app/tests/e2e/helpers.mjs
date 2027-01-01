import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const {chromium} = createRequire(import.meta.url)('playwright');
const TYPES = {html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', wasm: 'application/wasm', png: 'image/png', ttf: 'font/ttf'};
export const app = fileURLToPath(new URL('../../', import.meta.url));

// BROWSER runs the tests in another Chromium, such as the older one some phones have.
export const launch = () => chromium.launch(process.env.BROWSER ? {executablePath: process.env.BROWSER, args: ['--no-sandbox', '--headless=new', '--disable-gpu']} : {});

export const launchWith = (...args) => chromium.launch({args});

/** Serves an exported app. Unknown addresses open the app itself, as they do on a real host. */
export async function serve(folder) {
  const server = createServer(async (request, response) => {
    const file = path.join(folder, decodeURIComponent(new URL(request.url, 'http://x').pathname));
    const send = async name => {
      const body = await readFile(name);
      response.writeHead(200, {'content-type': TYPES[path.extname(name).slice(1)] || 'application/octet-stream'}).end(body);
    };
    await send(file).catch(() => send(path.join(folder, 'index.html')));
  });
  await new Promise(resolve => server.listen(0, 'localhost', resolve));
  return {url: `http://localhost:${server.address().port}`, close: () => { server.closeAllConnections(); server.close(); }};
}

/** A photo of a slightly turned receipt on a table, in English and Hindi. */
export async function receiptPhoto(browser) {
  const page = await browser.newPage({viewport: {width: 1500, height: 2000}});
  const font = await readFile(path.join(app, 'node_modules/@expo-google-fonts/noto-sans-devanagari/400Regular/NotoSansDevanagari_400Regular.ttf'), 'base64');
  await page.setContent(`<style>
    @font-face { font-family: Receipt; src: url(data:font/ttf;base64,${font}) }
    body { margin: 0; height: 2000px; background: #5a4030 }
    div { position: absolute; left: 180px; top: 200px; width: 1000px; height: 1400px; padding: 60px; background: #f4f1ea; color: #222; font: 38px/1.6 Receipt; transform: perspective(3000px) rotateX(8deg) rotateZ(-2deg) }
  </style><div><h1>Rent receipt</h1><p>The deposit remains with the landlord until the lease ends.</p><p>यह रसीद किराए के भुगतान के लिए है।</p></div>`);
  await page.evaluate(() => document.fonts.ready);
  const photo = await page.screenshot();
  await page.close();
  return photo;
}
