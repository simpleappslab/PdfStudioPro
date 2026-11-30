import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const output = 'pdf-site';
await mkdir(path.join(output, 'vendor'), { recursive: true });
await mkdir(path.join(output, 'assets'), { recursive: true });

const modules = (await readdir('dist')).filter(name => /^pdf-.+\.(css|js|mjs)$/.test(name));
const assets = [
  ...modules,
  'styles.css',
  'pi-mask.js',
  'assets/icon48.png',
  'vendor/pdfjs',
  'vendor/qpdf',
  'vendor/ocr',
  'vendor/pdf-lib.min.js',
  'vendor/LICENSE-pdf-lib.md',
  'vendor/fflate.mjs',
  'vendor/LICENSE-fflate.txt',
];

await Promise.all(assets.map(asset =>
  cp(path.join('dist', asset), path.join(output, asset), { recursive: true })
));

const backLink = '<a href="index.html">← Notes</a>';
const page = await readFile('dist/pdf-studio.html', 'utf8');
if (!page.includes(backLink)) throw Error('PDF Studio navigation markup changed.');
await writeFile(path.join(output, 'index.html'), page.replace(
  backLink,
  '<a href="https://simpleappslab.github.io/note-studio-pro/">← Notes</a>'
));
