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
await Promise.all(['workspace.css', 'workspace.js', 'sample-document.mjs'].map(name =>
  cp(new URL(name, uiDirectory), path.join(output, name))
));

const rail = `<nav class="workspace-rail" aria-label="Workspace">
      <button id="workspace-open" type="button"><span class="rail-icon" aria-hidden="true">+</span>Open</button>
      <button id="mobile-pages" type="button" aria-controls="page-sidebar" aria-expanded="false"><span class="rail-icon" aria-hidden="true">▤</span>Pages</button>
      <button id="mobile-tools" type="button" aria-controls="document-tools" aria-expanded="false"><span class="rail-icon" aria-hidden="true">☷</span>Tools</button>
      <button id="workspace-search" type="button" aria-controls="search" aria-pressed="false"><span class="rail-icon" aria-hidden="true">⌕</span>Search</button>
    </nav>`;
const replacements = [
  ['    <a href="index.html">← Notes</a>', '    <span class="pdf-mark" aria-hidden="true">PDF</span>'],
  ['<h1>PDF Studio</h1>', '<h1>PDF Studio Pro</h1>'],
  ['  <link rel="stylesheet" href="pdf-studio.css">', '  <link rel="stylesheet" href="pdf-studio.css">\n  <link rel="stylesheet" href="workspace.css">\n  <script defer src="workspace.js"></script>'],
  ['  <div class="pdf-body">', '  <div class="pdf-body">\n    ' + rail],
  ['        <button class="mobile-only" id="mobile-pages" aria-controls="page-sidebar" aria-expanded="false">Pages</button>\n', ''],
  ['        <button class="mobile-only" id="mobile-tools" aria-controls="document-tools" aria-expanded="false">Tools</button>\n', ''],
  ['      <h2 id="pages-heading">', '      <button class="sheet-handle" type="button" aria-label="Close pages panel"></button>\n      <h2 id="pages-heading">'],
  ['class="pdf-options" aria-label="Document tools">\n', 'class="pdf-options" aria-label="Document tools">\n      <button class="sheet-handle" type="button" aria-label="Close tools panel"></button>\n      <h2 class="panel-heading">Document tools</h2>\n'],
  [
    '          <h2>Open a PDF to begin</h2>\n          <p>Choose a file or drop it here.</p>',
    '          <div class="paper-illustration" aria-hidden="true"></div>\n          <h2>Open a PDF to begin</h2>\n          <p>Edit, organize, or review a PDF. Your files stay on this device.<span class="drop-hint"> You can also drop a PDF here.</span></p>\n          <div class="empty-actions"><button id="empty-open" class="primary" type="button">Choose PDF</button><button id="workspace-sample" type="button">Try a sample</button></div>',
  ],
  [
    '        <div id="page-surface" hidden>',
    '        <div id="workspace-loading" hidden role="status" aria-label="Preparing PDF">\n          <span class="skeleton skeleton-mark"></span><span class="skeleton skeleton-title"></span>\n          <span class="skeleton skeleton-line"></span><span class="skeleton skeleton-action"></span>\n        </div>\n        <div id="page-surface" hidden>',
  ],
  [
    '  <footer class="studio-footer">',
    '  <div id="workspace-error" hidden>\n    <span role="alert"></span>\n    <button id="workspace-retry" type="button">Choose another PDF</button>\n    <button id="workspace-dismiss" type="button" aria-label="Dismiss error">Close</button>\n  </div>\n  <footer class="studio-footer">',
  ],
];

function replaceChecked(source, changes) {
  for (const [before, after] of changes) {
    if (!source.includes(before)) throw Error('PDF Studio markup changed: ' + before.trim());
    source = source.replace(before, after);
  }
  return source;
}

const page = await readFile('dist/pdf-studio.html', 'utf8');
await writeFile(path.join(output, 'index.html'), replaceChecked(page, replacements));

const enginePath = path.join(output, 'pdf-studio.mjs');
const engine = await readFile(enginePath, 'utf8');
const operationEvent = "document.getElementById('pdf-app').dispatchEvent(new CustomEvent('pdf-operation', { detail:";
await writeFile(enginePath, replaceChecked(engine, [
  ['  busy = true;\n  refreshControls();\n  try {\n    await operation();',
    '  busy = true;\n  refreshControls();\n  ' + operationEvent + ' { active: true } }));\n  try {\n    await operation();'],
  ["    if (error?.name !== 'AbortError') status(error?.message || 'The PDF operation failed.');",
    "    if (error?.name !== 'AbortError') {\n      const message = error?.message || 'The PDF operation failed.';\n      status(message);\n      " + operationEvent + " { error: String(message) } }));\n    }"],
  ["$('open').onclick = () => void run", "document.querySelector('#workspace-sample').addEventListener('click', () => void run(async () => {\n  if (!confirmReplacement()) return;\n  const { makeSamplePdf } = await import('./sample-document.mjs');\n  const bytes = await makeSamplePdf(lib);\n  await openFile(new File([bytes], 'Northline Studio - Invoice 1042.pdf', { type: 'application/pdf' }));\n}));\n\n$('open').onclick = () => void run"],
  ['    busy = false;\n    refreshControls();\n  }\n}\n\nfunction transformPdf',
    '    busy = false;\n    refreshControls();\n    ' + operationEvent + ' { active: false } }));\n  }\n}\n\nfunction transformPdf'],
]));
