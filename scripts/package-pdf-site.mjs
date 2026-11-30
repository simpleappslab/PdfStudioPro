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
  'diff-core.js',
  'diff-worker.js',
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

const uiDirectory = new URL('../ui/', import.meta.url);
await Promise.all(['workspace.css', 'workspace.js'].map(name =>
  cp(new URL(name, uiDirectory), path.join(output, name))
));

const replacements = [
  [
    '    <a href="index.html">← Notes</a>',
    '    <span class="pdf-mark" aria-hidden="true">PDF</span>',
  ],
  [
    '  <link rel="stylesheet" href="pdf-studio.css">',
    '  <link rel="stylesheet" href="pdf-studio.css">\n  <link rel="stylesheet" href="workspace.css">\n  <script defer src="workspace.js"></script>',
  ],
  [
    '          <h2>Open a PDF to begin</h2>\n          <p>Choose a file or drop it here.</p>',
    '          <span class="pdf-mark" aria-hidden="true">PDF</span>\n          <h2>Open a PDF to begin</h2>\n          <p>Your files stay on this device.<span class="drop-hint"> You can also drop a PDF here.</span></p>\n          <button id="empty-open" class="primary" type="button">Choose PDF</button>',
  ],
];

let page = await readFile('dist/pdf-studio.html', 'utf8');
for (const [before, after] of replacements) {
  if (!page.includes(before)) throw Error('PDF Studio markup changed: ' + before.trim());
  page = page.replace(before, after);
}
await writeFile(path.join(output, 'index.html'), page);
