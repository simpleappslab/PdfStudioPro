import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import plans from '../ui/plans.config.mjs';
import { HOME, SITE, robots, sitemap, taskList, taskPage, tasks, welcomeData } from './task-pages.mjs';
import { legalLinks, legalPages, makerLine } from './legal-pages.mjs';
import { batchFixes, coreFixes, engineFixes, pageFixes } from './engine-fixes.mjs';

const output = 'pdf-site';
if (!(await readFile('dist/pdf-studio.mjs', 'utf8')).includes("transformPdf(data, 'rewrite')")) {
  throw Error('This Note Studio Pro version leaves deleted pages in saved PDFs. Use one that includes its pull request 13.');
}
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

// pdf.js carries fill-ins for older browsers but misses these two. Without the first no PDF opens before
// Chrome 119 or Safari 17.4, and without the second text is not drawn before Chrome 114 or Safari 17.4.
// Its worker is a separate world, so both files need them.
const missingInPdfjs = `Promise.withResolvers ??= function () { let resolve, reject; const promise = new this((yes, no) => { resolve = yes; reject = no; }); return {promise, resolve, reject}; };
ArrayBuffer.prototype.transferToFixedLength ??= function (length = this.byteLength) { const next = new Uint8Array(length); next.set(new Uint8Array(this, 0, Math.min(length, this.byteLength))); return next.buffer; };
`;
for (const name of ['pdf.mjs', 'pdf.worker.mjs']) {
  const file = path.join(output, 'vendor/pdfjs', name);
  await writeFile(file, missingInPdfjs + await readFile(file, 'utf8'));
}

const uiDirectory = new URL('../ui/', import.meta.url);
await Promise.all(['workspace.css', 'workspace.js', 'theme-start.js', 'sample-document.mjs', 'pro-core.mjs', 'pro-tools.mjs', 'pro-tools.css', 'plans.config.mjs', 'home.mjs', 'home-core.mjs', 'settings.mjs', 'shell.mjs', 'shell.css', 'icons.mjs', 'scanner.mjs', 'scan-core.mjs', 'signing.mjs', 'sign-core.mjs', 'cloud.mjs', 'account.mjs', 'signin.html', 'signin-page.mjs', 'drive.mjs', 'drive-page.mjs', 'drive.html', 'drive-pick.mjs', 'drive-pick.html', 'requests.mjs', 'request-core.mjs', 'sign-page.mjs', 'sign-page.css', 'content-core.mjs', 'annot-core.mjs', 'viewer.mjs', 'viewer-core.mjs', 'editor.mjs', 'editor.css', 'organizer.mjs', 'organizer-core.mjs', 'essentials.mjs', 'app.webmanifest', 'signature-pad.mjs', 'dom.mjs', 'touch.mjs', 'touch.css', 'welcome.css', 'welcome.js'].map(name =>
  cp(new URL(name, uiDirectory), path.join(output, name))
));

await cp(new URL('assets/', uiDirectory), path.join(output, 'assets'), { recursive: true });
// The React landing page, built from landing/ with `npm run build` there and committed as ui/landing/.
await cp(new URL('landing/', uiDirectory), path.join(output, 'landing'), { recursive: true });

// Cloud features (signature requests, Office to PDF) switch on when the build knows the Supabase
// project: from the PDFSTUDIO_SUPABASE_URL and PDFSTUDIO_SUPABASE_KEY variables, or ui/cloud.config.json.
// The key is the public anon or publishable key, which is safe to ship in the page.
const localCloud = await readFile(new URL('cloud.config.json', uiDirectory), 'utf8').then(JSON.parse).catch(() => ({}));
const supabaseUrl = (process.env.PDFSTUDIO_SUPABASE_URL || localCloud.supabaseUrl || '').trim().replace(/\/+$/, '');
const supabaseKey = (process.env.PDFSTUDIO_SUPABASE_KEY || localCloud.supabaseKey || '').trim();
let cloudOrigin = null;
if (supabaseUrl) {
  const url = new URL(supabaseUrl);
  const local = url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname);
  if (url.protocol !== 'https:' && !local) throw Error('PDFSTUDIO_SUPABASE_URL must start with https://');
  if (!supabaseKey) throw Error('Set PDFSTUDIO_SUPABASE_KEY to the project\'s anon or publishable key.');
  if (/service_role|sb_secret_/.test(supabaseKey) || /"role":"service_role"/.test(Buffer.from(supabaseKey.split('.')[1] || '', 'base64').toString())) {
    throw Error('PDFSTUDIO_SUPABASE_KEY is a secret key. Use the anon or publishable key instead.');
  }
  cloudOrigin = url.origin;
}
// These two send PDFs to a server, so each needs its own switch on top of the Supabase project.
const requests = Boolean(cloudOrigin) && process.env.PDFSTUDIO_SIGN_REQUESTS === 'on';
const office = Boolean(cloudOrigin) && process.env.PDFSTUDIO_OFFICE_TO_PDF === 'on';
// The public id of a Google OAuth client. With it, people can save to their own Google Drive.
const googleClientId = (process.env.PDFSTUDIO_GOOGLE_CLIENT_ID || '').trim();
if (googleClientId && !/^[\w-]+\.apps\.googleusercontent\.com$/.test(googleClientId)) throw Error('PDFSTUDIO_GOOGLE_CLIENT_ID should end in .apps.googleusercontent.com. Never put the client secret here.');
// The public key of Google's file chooser, limited to this site in Google Cloud. With it, people can also open from their Drive.
const googleApiKey = (process.env.PDFSTUDIO_GOOGLE_API_KEY || '').trim();
if (googleApiKey && (!/^[\w.-]{30,}$/.test(googleApiKey) || googleApiKey.startsWith('GOCSPX-'))) throw Error('PDFSTUDIO_GOOGLE_API_KEY should be an API key, which usually starts with AIza. Never put the client secret here.');
await writeFile(path.join(output, 'cloud.json'), JSON.stringify({
  ...(cloudOrigin ? {supabaseUrl, supabaseKey, requests, office} : {}), ...(googleClientId ? {googleClientId, ...(googleApiKey ? {googleApiKey} : {})} : {}),
}) + '\n');
const servers = [cloudOrigin, googleClientId && 'https://www.googleapis.com'].filter(Boolean).join(' ');
const allowCloud = html => servers ? replaceChecked(html, [["connect-src 'self'", "connect-src 'self' " + servers]]) : html;

// node-forge (BSD-3-Clause) powers digital ID signing; installed by the root package.json.
const forgeDirectory = new URL('../node_modules/node-forge/', import.meta.url);
await Promise.all([['dist/forge.min.js', 'forge.min.js'], ['dist/prime.worker.min.js', 'prime.worker.min.js'], ['LICENSE', 'LICENSE-node-forge.txt']].map(([from, to]) =>
  cp(new URL(from, forgeDirectory), path.join(output, 'vendor', to))
));

// The bundled fontkit needs this runtime (MIT) to shape Hindi text; without it OCR and stamps in Hindi fail.
const runtimeDirectory = new URL('../node_modules/regenerator-runtime/', import.meta.url);
await Promise.all([['runtime.js', 'regenerator-runtime.js'], ['LICENSE', 'LICENSE-regenerator-runtime.txt']].map(([from, to]) =>
  cp(new URL(from, runtimeDirectory), path.join(output, 'vendor', to))
));


const glyphs = {
  "open": "<path d=\"M3 18V6a2 2 0 0 1 2-2h4l2 3h8a2 2 0 0 1 2 2v2M3 18l3-7h15l-3 7H3Z\"/>",
  "save": "<path d=\"M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4\"/>",
  "pages": "<rect x=\"8\" y=\"4\" width=\"12\" height=\"16\" rx=\"2\"/><path d=\"M4 7v11m8-9h4m-4 4h4\"/>",
  "tools": "<path d=\"M4 7h16M4 17h16\"/><circle cx=\"8\" cy=\"7\" r=\"2\" fill=\"var(--bg)\"/><circle cx=\"15\" cy=\"17\" r=\"2\" fill=\"var(--bg)\"/>",
  "search": "<circle cx=\"10.5\" cy=\"10.5\" r=\"5.5\"/><path d=\"m15 15 4.5 4.5\"/>",
  "moon": "<path d=\"M20 15A8.5 8.5 0 0 1 9 4a8.5 8.5 0 1 0 11 11Z\"/>",
  "sun": "<circle cx=\"12\" cy=\"12\" r=\"4\"/><path d=\"M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19m0-14-1.5 1.5m-11 11L5 19\"/>",
  "more": "<circle cx=\"5\" cy=\"12\" r=\"1\"/><circle cx=\"12\" cy=\"12\" r=\"1\"/><circle cx=\"19\" cy=\"12\" r=\"1\"/>",
  "prev": "<path d=\"m14 6-6 6 6 6\"/>",
  "next": "<path d=\"m10 6 6 6-6 6\"/>",
  "undo": "<path d=\"M4 10h10a5 5 0 0 1 0 10M4 10l4-4m-4 4 4 4\"/>",
  "redo": "<path d=\"M20 10H10a5 5 0 0 0 0 10m10-10-4-4m4 4-4 4\"/>"
};
const icon = (name, className = '') => '<svg class="workspace-icon ' + className + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + glyphs[name] + '</svg>';
const fileActions = `<div class="file-actions" aria-label="File actions">
    <button id="open" class="primary" type="button">${icon('open')}<span>Open PDF</span></button>
    <button data-op="save-as" type="button">${icon('save')}<span>Save As</span></button>
  </div>`;

const rail = `<nav class="workspace-rail" aria-label="Workspace">
      <button id="mobile-pages" type="button" aria-controls="page-sidebar" aria-expanded="false">${icon('pages')}Pages</button>
      <button id="mobile-tools" type="button" aria-controls="document-tools" aria-expanded="false">${icon('tools')}Tools</button>
      <button id="workspace-search" type="button" aria-controls="search" aria-pressed="false">${icon('search')}Search</button>
    </nav>`;
// The front page is the landing page (ui/welcome.html) and the app is app.html.
// Google Search Console proves who owns the site with this code (the GOOGLE_SITE_VERIFICATION variable).
const owner = (process.env.GOOGLE_SITE_VERIFICATION || '').trim();
if (owner && !/^[\w-]{20,100}$/.test(owner)) throw Error('GOOGLE_SITE_VERIFICATION should be only the code inside content="…".');
const verification = owner ? `\n  <meta name="google-site-verification" content="${owner}">` : '';
const replacements = [
  ['      <button id="open" class="primary">Open PDF</button>\n', ''],
  ['      <button data-op="save-as">Save As</button>\n', ''],
  ['<button id="theme" aria-pressed="false">Dark mode</button>',
    '<button id="theme" class="icon-control" type="button" aria-label="Dark mode" title="Dark mode" aria-pressed="false">' + icon('moon', 'moon-icon') + icon('sun', 'sun-icon') + '</button>'],
  ['aria-expanded="false">Actions</button>', 'aria-expanded="false" aria-label="Actions" title="Actions">' + icon('more') + '</button>'],
  ['aria-label="Previous page">‹</button>', 'aria-label="Previous page">' + icon('prev') + '</button>'],
  ['aria-label="Next page">›</button>', 'aria-label="Next page">' + icon('next') + '</button>'],
  ['<button data-op="undo">Undo</button>', '<button data-op="undo" aria-label="Undo" title="Undo">' + icon('undo') + '</button>'],
  ['<button data-op="redo">Redo</button>', '<button data-op="redo" aria-label="Redo" title="Redo">' + icon('redo') + '</button>'],
  ['<span id="document-state"></span>', '<span id="document-state"></span>\n    ' + fileActions],
  ['    <a href="index.html">← Notes</a>', '    <img class="pdf-mark" src="assets/pdf-studio-mark.svg" alt="" width="40" height="40">'],
  ['<link rel="icon" href="assets/icon48.png">', '<link rel="icon" type="image/svg+xml" href="assets/pdf-studio-mark.svg">'],
  ['<h1>PDF Studio</h1>', '<h1>Pagebrisk PDF</h1>'],
  ['  <title>AllNote PDF Studio</title>', `  <title>Pagebrisk PDF: free PDF editor that works on your device</title>
  <meta name="description" content="Edit text, sign, fill forms, scan, merge, compress and convert PDFs in your browser. Your files stay on your device.">
  <link rel="canonical" href="${SITE}app.html">
  <meta name="theme-color" content="#4f46d6">
  <meta property="og:type" content="website">
  <meta property="og:title" content="Pagebrisk PDF">
  <meta property="og:description" content="Edit, sign, fill and organize PDFs. Everything happens on your device.">
  <link rel="manifest" href="app.webmanifest">
  <link rel="apple-touch-icon" href="assets/icon-180.png">
  <meta name="mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-title" content="Pagebrisk">`],
  // The on-page toolbar replaces the engine's single-page drawing buttons.
  ['<div class="tool-grid" role="group" aria-label="Place on page">', '<div class="tool-grid" role="group" aria-label="Place on page" hidden>'],
  ['      <details open>\n        <summary>Markup</summary>', '      <details>\n        <summary>Watermark and exact placement</summary>'],
  ['<p id="tool-help">', '<p id="tool-help" hidden>'],
  ['<details id="existing-text">', '<details id="existing-text" hidden>'],
  ['<summary>AcroForm</summary>', '<summary>Form fields</summary>'],
  ['<option value="fit">Fit width</option>', '<option value="auto">Automatic</option><option value="fit">Fit width</option><option value="page">Whole page</option>'],
  ['<option value="1" selected>100%</option>', '<option value="1">100%</option><option value="1.25">125%</option>'],
  ['<option value="2">200%</option>', '<option value="2">200%</option><option value="3">300%</option><option value="4">400%</option>'],
  ['<button id="find">Find next</button>', '<button id="find-prev" type="button" aria-label="Previous match" title="Previous match">' + icon('prev') + '</button><button id="find" aria-label="Next match" title="Next match">' + icon('next') + '</button><output id="find-count"></output>'],
  ['  <link rel="stylesheet" href="pdf-studio.css">', '  <link rel="stylesheet" href="pdf-studio.css">\n  <link rel="stylesheet" href="workspace.css">\n  <link rel="stylesheet" href="pro-tools.css">\n  <link rel="stylesheet" href="editor.css">\n  <script defer src="workspace.js"></script>'],
  ['  <script type="module" src="pdf-studio.mjs"></script>', '  <script type="module" src="pdf-studio.mjs"></script>\n  <script type="module" src="viewer.mjs"></script>\n  <script type="module" src="editor.mjs"></script>\n  <script type="module" src="organizer.mjs"></script>\n  <script type="module" src="pro-tools.mjs"></script>\n  <script type="module" src="home.mjs"></script>\n  <script type="module" src="essentials.mjs"></script>'],
  ['<body>\n<main id="pdf-app">', '<body>\n<script src="theme-start.js"></script>\n<main id="pdf-app" data-starting>'],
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
    if (!source.includes(before)) throw Error('Pagebrisk markup changed: ' + before.trim());
    source = source.replace(before, after);
  }
  return source;
}

// The shell stylesheet comes last: it lays out the top bar, dock and tool menu.
replacements.push(['  <script defer src="workspace.js"></script>', '  <link rel="stylesheet" href="shell.css">\n  <link rel="stylesheet" href="touch.css">\n  <script defer src="workspace.js"></script>']);

const page = await readFile('dist/pdf-studio.html', 'utf8');
await writeFile(path.join(output, 'app.html'), allowCloud(replaceChecked(page, [...pageFixes, ...replacements])));
await writeFile(path.join(output, 'sign.html'), allowCloud(await readFile(new URL('sign.html', uiDirectory), 'utf8')));

// The landing page offers the phone apps only once there is a release to download. The publish workflow passes
// its files in APP_FILES, for example {"Pagebrisk-PDF.apk": {"url": "https://github.com/…", "size": 16000000}}.
const appFiles = JSON.parse(process.env.APP_FILES || '{}');
const [android, iphone] = ['Pagebrisk-PDF.apk', 'Pagebrisk-PDF-unsigned.ipa'].map(name => appFiles[name]);
for (const file of [android, iphone]) if (file && !(/^https:\/\/github\.com\/[\w./-]+$/.test(file.url) && file.size > 0)) throw Error('APP_FILES needs github.com addresses and sizes.');
const megabytes = file => file && Math.round(file.size / 1e6);
const limit = plans.trialUsesPerDay;
let welcome = (await readFile(new URL('welcome.html', uiDirectory), 'utf8')).replaceAll(HOME, SITE)
  .replace(/<link rel="canonical"[^>]*>/, tag => tag + verification);
for (const [name, keep] of [['android-ready', android], ['android-waiting', !android], ['iphone-ready', iphone], ['iphone-waiting', !iphone]]) {
  const block = new RegExp(`[ \\t]*<!--${name}-->\\n([\\s\\S]*?)[ \\t]*<!--/${name}-->\\n`, 'g');
  if (!welcome.includes(`<!--${name}-->`)) throw Error('The landing page lost its ' + name + ' part.');
  welcome = welcome.replace(block, (_, inside) => keep ? inside : '');
}
const words = {
  ANDROID_URL: android?.url, ANDROID_NOTE: android && `${megabytes(android)} MB, for Android 7 or newer.`,
  IPHONE_URL: iphone?.url, IPHONE_SIZE: megabytes(iphone),
  // Without a daily limit in plans.config.mjs, no page mentions one or marks a tool as Pro.
  PRO_MARK: limit ? ' <b>Pro</b>' : '', PRO_TOOLS: limit ? ` The ones marked Pro have a limit of ${limit} uses a day.` : '',
  PRO_ANSWER: limit ? ` The tools marked Pro share a limit of ${limit} uses a day.` : '', PRO_FREE: limit ? limit + ' free uses a day' : 'Free',
  CLOUD_NOTE: requests && office ? 'The two exceptions are asking others to sign and turning Office files into PDFs, which need our server and say so first. '
    : requests ? 'The one exception is asking others to sign, which needs our server and says so first. '
    : office ? 'The one exception is turning Office files into PDFs, which needs our server and says so first. ' : '',
};
words.TASKS = taskList();
// The privacy policy and the terms, once ui/legal.config.mjs says who stands behind them.
const legal = await legalPages({...(await import(new URL('legal.config.mjs', uiDirectory))).default, email: plans.supportEmail}, {PRO_LIMIT: limit ? ` On the website, the tools marked Pro share a limit of ${limit} uses a day.` : ''}, {accounts: Boolean(cloudOrigin)});
if (legal.length && (requests || office)) throw Error('The privacy policy says that we never receive a PDF. Update ui/legal/ for signing requests and Office files, then remove this check.');
words.LEGAL_LINKS = legalLinks(legal);
words.MAKER_LINE = makerLine(plans.supportEmail);
words.DATA = '{{DATA}}'; // Filled in last, from the finished page.
if (!legal.length) console.warn('The privacy policy and terms are left out: fill in the date in ui/legal.config.mjs and supportEmail in ui/plans.config.mjs.');
const fillIn = html => html.replace(/\{\{(\w+)\}\}/g, (_, name) => {
  if (words[name] == null) throw Error('A page asks for an unknown ' + name + '.');
  return words[name];
});
const front = fillIn(welcome);
await writeFile(path.join(output, 'index.html'), front.replace('{{DATA}}', () => welcomeData(front, plans.supportEmail)));
await writeFile(path.join(output, 'robots.txt'), robots);
// The landing page used to be here, and links to it may be anywhere.
await writeFile(path.join(output, 'welcome.html'), `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta http-equiv="refresh" content="0; url=./">
  <link rel="canonical" href="${SITE}">
  <title>Pagebrisk PDF</title>
</head>
<body><p><a href="./">Go to Pagebrisk PDF</a></p></body>
</html>
`);
for (const task of tasks) await writeFile(path.join(output, task.file), fillIn(taskPage(task)));
await writeFile(path.join(output, 'sitemap.xml'), sitemap(legal.filter(page => page.link).map(page => page.file)));
for (const page of legal) await writeFile(path.join(output, page.file), page.html);

await cp(new URL('text-font.mjs', uiDirectory), path.join(output, 'text-font.mjs'));
for (const [name, fixes] of [['pdf-batch.mjs', batchFixes], ['pdf-studio-core.js', coreFixes]]) {
  const file = path.join(output, name);
  await writeFile(file, replaceChecked(await readFile(file, 'utf8'), fixes));
}

const enginePath = path.join(output, 'pdf-studio.mjs');
const engine = replaceChecked(await readFile(enginePath, 'utf8'), engineFixes);
const operationEvent = "document.getElementById('pdf-app').dispatchEvent(new CustomEvent('pdf-operation', { detail:";
await writeFile(enginePath, replaceChecked(engine, [
  // Edits on the page are saved in the background. Buttons stay on meanwhile, and a click waits for the save.
  ['async function run(operation) {\n  if (busy) return;\n', `let saving = null;
let settling = false;
async function run(operation, quiet = false) {
  if (busy && saving) await saving;
  if (busy) return;
  let saved;
  if (quiet) saving = new Promise(resolve => { saved = resolve; });
  try { await work(operation); } finally { if (quiet) { saving = null; refreshControls(); saved(); } }
}
async function work(operation) {
`],
  ['control.disabled = busy ||', 'control.disabled = (busy && !saving) ||'],
  ['$(id).disabled = busy;', '$(id).disabled = busy && !saving;'],
  ["'aria-busy', String(busy)", "'aria-busy', String(busy && !saving)"],
  ['if (!tool || busy ||', 'if (!tool || (busy && !saving) ||'],
  // Such a save keeps the tool in use and the redactions that are marked but not exported yet.
  ['  regions = [];\n  ignoredText.clear();\n  renderRegions();\n  setTool(\'\');\n', "  if (!settling) {\n    regions = [];\n    ignoredText.clear();\n    setTool('');\n  }\n  renderRegions();\n"],
  ['  busy = true;\n  refreshControls();\n  try {\n    await operation();',
    '  busy = true;\n  refreshControls();\n  ' + operationEvent + ' { active: true } }));\n  try {\n    // Save edits still open on the page before anything else reads the document.\n    settling = true;\n    try { for (const hook of beforeOperation) await hook(); } finally { settling = false; }\n    await operation();'],
  ['let thumbGeneration = 0;', `let thumbGeneration = 0;
let documentId = 0;
const beforeOperation = new Set();
const announce = (name, detail) => studio.dispatchEvent(new CustomEvent(name, {detail}));`],
  // The continuous viewer draws the pages. The engine keeps one page at scale 1 to check that edits still open.
  ["  const scale = Math.min($('zoom').value === 'fit' ? 1 : Number($('zoom').value), 8100", '  const scale = Math.min(1, 8100'],
  ["  $('pages').children[page - 1]?.firstElementChild.setAttribute('aria-current', 'page');\n}", `  $('pages').children[page - 1]?.firstElementChild.setAttribute('aria-current', 'page');
}

function syncPage(index, view) {
  markup.width = Math.ceil(view.width);
  markup.height = Math.ceil(view.height);
  viewport = view;
  if (page !== index) {
    resetEditBlocks();
    page = index;
    $('range').value = String(page);
    $('position').textContent = page + ' / ' + viewer.numPages;
    $('pages').querySelector('[aria-current]')?.removeAttribute('aria-current');
    $('pages').children[page - 1]?.firstElementChild.setAttribute('aria-current', 'page');
    refreshControls();
  }
  drawDraft();
}`],
  ["  if (old) void old.destroy().catch(() => {});\n}", "  announce('pdf-document', {index, documentId});\n  if (old) void old.destroy().catch(() => {});\n}"],
  ["  const rendered = await viewPage(viewer, index);\n  setTool('');\n  showPage(index, rendered);\n  $('pages')", "  const pdfPage = await viewer.getPage(index);\n  setTool('');\n  syncPage(index, pdfPage.getViewport({scale: 1}));\n  announce('pdf-page', {index});\n  $('pages')"],
  ['async function replaceDocument(state, name, file = null, handle = null) {\n', 'async function replaceDocument(state, name, file = null, handle = null) {\n  documentId++;\n'],
  ["  ctx.fillStyle = '#a8353280';\n  if (viewport) {", "  announce('pdf-regions', {});\n  if (false) {"],
  ['  while (undo.length > 5 || undo.reduce((total, item) => total + item.state.data.length, 0) > 100 * 1024 * 1024) {', '  while (undo.length > 60 || undo.reduce((total, item) => total + item.state.data.length, 0) > 200 * 1024 * 1024) {'],
  ["  const next = button.dataset.tool;\n", "  const next = button.dataset.tool;\n    announce('pdf-engine-tool', {tool: next});\n"],
  ['function renderRegions() {\n', "function renderRegions() {\n  announce('pdf-regions', {});\n"],
  // Pixel exports keep what this app placed on the page, exactly as it is shown.
  ["  await intelligenceOperation(async signal => {\n    const data = await rasterRedact(lib, viewer.numPages, index => renderPixels(index, 2, viewer, signal), selected,", `  await intelligenceOperation(async signal => {
    const {flattenObjects} = await import('./annot-core.mjs');
    const flat = await engine.open(current.data);
    const flatTask = flattenObjects(lib, flat) ? readPdf(await flat.save({updateFieldAppearances: false})) : null;
    const pixels = flatTask ? await flatTask.promise : viewer;
    const data = await rasterRedact(lib, viewer.numPages, index => renderPixels(index, 2, pixels, signal), selected,`],
  ["    signal.throwIfAborted();\n    download(await exportBytes(data), stem() + (redacting", "    void flatTask?.destroy();\n    signal.throwIfAborted();\n    download(await exportBytes(data), stem() + (redacting"],
  ["  pdfPage.cleanup();\n  return rows;\n}", `  // Text this app placed is an annotation, so look for sensitive details there too.
  for (const note of await pdfPage.getAnnotations()) {
    const text = note.contentsObj?.str?.trim();
    if (!text || !note.rect || note.subtype === 'Popup') continue;
    const [a, b] = [view.convertToViewportPoint(note.rect[0], note.rect[1]), view.convertToViewportPoint(note.rect[2], note.rect[3])];
    rows.push({index, text: text.slice(0, 4000), box: rectangle(a, b, view.width, view.height)});
  }
  pdfPage.cleanup();
  return rows;
}`],
  ["    if (error?.name !== 'AbortError') status(error?.message || 'The PDF operation failed.');",
    "    if (error?.name !== 'AbortError') {\n      const message = error?.message || 'The PDF operation failed.';\n      status(message);\n      " + operationEvent + " { error: String(message) } }));\n    }"],
  ["$('open').onclick = () => void run", "document.querySelector('#workspace-sample').addEventListener('click', () => void run(async () => {\n  if (!confirmReplacement()) return;\n  const { makeSamplePdf } = await import('./sample-document.mjs');\n  const bytes = await makeSamplePdf(lib);\n  await openFile(new File([bytes], 'Northline Studio - Invoice 1042.pdf', { type: 'application/pdf' }));\n}));\n\n$('open').onclick = () => void run"],
  // Phones take finished files through the share sheet or the app's own folder instead of a download.
  ["function download(data, name, type = 'application/pdf') {\n", "function download(data, name, type = 'application/pdf') {\n  if (globalThis.PDFStudioDeliver?.(data, name, type)) return;\n"],
  ["    download(data, filename);\n    saved = current;\n    status('Download requested for ' + filename + '.');", `    const place = globalThis.PDFStudioSave ? await globalThis.PDFStudioSave(data, filename) : download(data, filename);
    if (place?.name) filename = core.safeFilename(place.name);
    saved = current;
    announce('pdf-saved', {data, name: filename, path: place?.path});
    status(place?.message || 'Download requested for ' + filename + '.');`],
  ["  original = {handle, file: await handle.getFile()};\n", "  original = {handle, file: await handle.getFile()};\n  announce('pdf-saved', {data, name: filename});\n"],
  // Expose a narrow bridge so the Pro tools module can read and replace the open document.
  ["window.addEventListener('beforeunload', event => {",
    `globalThis.PDFStudioBridge = Object.freeze({
  lib, core, engine, pdfjs, beforeOperation, rasterPage: renderPixels, canvasBlob, readPdf,
  get documentId() { return documentId; },
  get dirty() { return current !== saved; },
  get canUndo() { return undo.length > 0; },
  get regions() { return regions; },
  get tool() { return tool; },
  get password() { return current?.password || ''; },
  get filename() { return filename; },
  sync: syncPage,
  go: index => run(() => go(index)),
  setTool,
  move: movePage,
  regionsChanged() { renderRegions(); refreshControls(); drawDraft(); },
  restore: (data, name) => run(async () => {
    if (!confirmReplacement()) return;
    await replaceDocument({data, password: ''}, name);
  }),
  get ready() { return Boolean(current && viewer); },
  get busy() { return busy; },
  get data() { return current.data; },
  get encrypted() { return Boolean(current?.password); },
  get page() { return page; },
  get viewer() { return viewer; },
  get name() { return stem(); },
  // The open PDF without deleted pages or text. Use this for anything that leaves the app.
  cleanData: () => exportBytes(current.data, ''),
  // The open PDF as Save would write it, with its password.
  outgoing: () => exportBytes(),
  change, run, status, download,
  // Files chosen on one of the website's own pages take the same way in as files chosen here.
  combine(kind, files) {
    const input = $(kind === 'merge' ? 'files' : 'image-files');
    if (kind === 'merge') fileMode = 'merge'; else imageMode = 'convert';
    const list = new DataTransfer();
    for (const file of files) list.items.add(file);
    input.multiple = true;
    input.files = list.files;
    input.onchange();
  },
  open: file => run(async () => {
    if (!confirmReplacement()) return;
    await openFile(file);
  }),
});
window.addEventListener('beforeunload', event => {`],
  // Tell the Home screen which file was opened, for recent files and the streak.
  ['  await replaceDocument(state, file.name, file, handle);\n}',
    "  await replaceDocument(state, file.name, file, handle);\n  " + operationEvent.replace('pdf-operation', 'pdf-opened') + ' { file } }));\n}'],
  ['The file changed outside PDF Studio.', 'The file changed outside Pagebrisk.'],
  ['    busy = false;\n    refreshControls();\n  }\n}\n\nfunction transformPdf',
    '    busy = false;\n    refreshControls();\n    ' + operationEvent + ' { active: false } }));\n  }\n}\n\nfunction transformPdf'],
]));

const digest = async names => {
  const hash = createHash('sha256');
  for (const name of names) hash.update(name + '\0').update(await readFile(path.join(output, name)));
  return hash.digest('hex').slice(0, 16);
};

// Browsers keep each file for ten minutes, so right after a publish a phone could pair the new page
// with old scripts. A version in every address makes a page load only the files it was built with.
const own = (await readdir(output)).filter(name => /\.(?:css|js|mjs|html)$/.test(name) && name !== 'sw.js').sort();
const release = (await digest(own)).slice(0, 10);
for (const name of own) {
  const file = path.join(output, name);
  const source = await readFile(file, 'utf8');
  const stamped = name.endsWith('.html')
    ? source.replace(/((?:href|src)=")([\w.-]+\.(?:css|js|mjs))"/g, `$1$2?v=${release}"`)
    : name.endsWith('.mjs') ? source.replace(/((?:\bfrom|\bimport)\s*\(?\s*)(['"])(\.\/[\w.-]+\.mjs)\2/g, `$1$2$3?v=${release}$2`) : source;
  if (stamped !== source) await writeFile(file, stamped);
}

// Offline use: the service worker holds the app itself and keeps large optional files (OCR, character
// maps, encryption) after their first use. The version follows the content, so any change is an update.
const files = (await readdir(output, { recursive: true, withFileTypes: true }))
  .filter(entry => entry.isFile()).map(entry => path.relative(output, path.join(entry.parentPath, entry.name)).split(path.sep).join('/')).sort();
const optional = name => /^vendor\/(?:ocr\/(?!fontkit\.js)|qpdf\/|pdfjs\/(?:cmaps|iccs|wasm)\/)/.test(name);
const skip = name => /LICENSE|\.map$|^(?:sw\.js|(?!app\.)[\w-]+\.html|sitemap\.xml|robots\.txt|sign-page\.|cloud\.json|welcome\.|landing\/|assets\/(?:welcome|fonts)\/)/.test(name) || optional(name);
const precache = files.filter(name => !skip(name));
const worker = await readFile(new URL('sw.js', uiDirectory), 'utf8');
await writeFile(path.join(output, 'sw.js'), worker
  .replace('__VERSION__', await digest(precache)).replace('__LARGE__', await digest(files.filter(optional)))
  .replace('__FILES__', JSON.stringify(precache)));
