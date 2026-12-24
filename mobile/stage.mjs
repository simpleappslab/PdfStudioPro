// Copies the finished site into www/ and adds the code that only the phone apps use.
import { cp, readFile, rm, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

const site = process.env.SITE || '../source/pdf-site';
await rm('www', { recursive: true, force: true });
await cp(site, 'www', { recursive: true });
// The app already holds every file, and requests are signed on the website.
for (const name of ['sw.js', 'app.webmanifest']) await rm('www/' + name, { force: true });
await build({ entryPoints: ['native.js'], outfile: 'www/native.mjs', bundle: true, format: 'esm', minify: true });

const page = await readFile('www/index.html', 'utf8');
const engine = page.search(/  <script type="module" src="pdf-studio\.mjs/);
if (engine < 0) throw Error('Could not find where the app starts.');
await writeFile('www/index.html', (page.slice(0, engine) + '  <script type="module" src="native.mjs"></script>\n' + page.slice(engine))
  .replace(/  <link rel="manifest"[^>]*>\n/, ''));
