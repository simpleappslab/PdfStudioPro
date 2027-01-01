// Turns ui/legal/*.md into the privacy policy and terms pages. The text uses only headings, paragraphs,
// lists, **bold** and [links](…), so this needs no Markdown library.
import {readFile} from 'node:fs/promises';
import {SITE, escape} from './task-pages.mjs';

const pages = [
  {file: 'privacy.html', source: 'privacy.md', link: 'Privacy policy', description: 'What PDF Studio Pro keeps on your device, what reaches anyone else, and how to contact us.'},
  {file: 'terms.html', source: 'terms.md', link: 'Terms', description: 'The agreement for using the PDF Studio Pro website and phone app.'},
];
const NEEDED = ['effective', 'email'];

const inline = text => escape(text)
  .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
  .replace(/\[(.+?)\]\((.+?)\)/g, '<a href="$2">$1</a>');
const idOf = heading => heading.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** The title of a page and its body as HTML. */
export function render(markdown) {
  const [first, ...blocks] = markdown.trim().split(/\n{2,}/);
  const body = blocks.map(block => {
    if (block.startsWith('## ')) return `<h2 id="${idOf(block.slice(3))}">${inline(block.slice(3))}</h2>`;
    const lines = block.split('\n');
    if (lines.every(line => line.startsWith('- '))) return `<ul>\n${lines.map(line => `<li>${inline(line.slice(2))}</li>`).join('\n')}\n</ul>`;
    return `<p>${lines.map(inline).join('<br>')}</p>`;
  }).join('\n');
  return {title: first.replace(/^# /, ''), body};
}

/** Both pages, or none while the support address or the date is missing. Everything else is optional. */
export async function legalPages(details, words = {}) {
  if (NEEDED.some(key => !details[key]?.trim())) return [];
  const [name, address, country, courts, effective, email] = ['name', 'address', 'country', 'courts', 'effective', 'email'].map(key => details[key]?.trim());
  const values = {...words, EFFECTIVE: effective, EMAIL: email, NAME: name || 'the developer of PDF Studio Pro',
    LAW: country && courts ? ` The law of ${country} applies to these terms, and the courts of ${courts} decide disputes.` : '',
    CONTACT: [name || 'PDF Studio Pro', address, `[${email}](mailto:${email})`].filter(Boolean).join('\n')};
  return Promise.all(pages.map(async page => {
    const source = await readFile(new URL('../ui/legal/' + page.source, import.meta.url), 'utf8');
    const {title, body} = render(source.replace(/\{\{(\w+)\}\}/g, (_, name) => {
      if (values[name] == null) throw Error(page.source + ' asks for an unknown ' + name + '.');
      return values[name];
    }));
    return {...page, html: layout({...page, title, body, effective: values.EFFECTIVE})};
  }));
}
export const legalLinks = list => list.map(page => `<a href="${page.file}">${page.link}</a>`).join('');

const layout = ({file, title, description, body, effective}) => `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'">
  <title>${title} | PDF Studio Pro</title>
  <meta name="description" content="${description}">
  <link rel="canonical" href="${SITE + file}">
  <meta name="theme-color" content="#4338c9">
  <link rel="manifest" href="app.webmanifest">
  <link rel="icon" type="image/svg+xml" href="assets/pdf-studio-mark.svg">
  <link rel="apple-touch-icon" href="assets/icon-180.png">
  <link rel="preload" href="assets/fonts/schibsted-grotesk.woff2" as="font" type="font/woff2" crossorigin>
  <script src="welcome.js"></script>
  <link rel="stylesheet" href="welcome.css">
</head>
<body>
  <a class="skip" href="#main">Skip to the page</a>
  <div class="hero">
    <header class="wrap top">
      <a class="brand" href="./"><img src="assets/pdf-studio-mark.svg" alt="" width="36" height="36">PDF Studio Pro</a>
      <nav aria-label="Page"><a href="app.html">Open the editor</a></nav>
    </header>
    <div class="wrap legal-head">
      <h1>${title}</h1>
      <p>In effect from ${escape(effective)}</p>
    </div>
  </div>
  <main id="main" class="wrap legal">
${body}
  </main>
  <footer>
    <div class="wrap">
      <nav aria-label="Footer"><a href="./">About</a>${legalLinks(pages)}</nav>
    </div>
  </footer>
</body>
</html>
`;
