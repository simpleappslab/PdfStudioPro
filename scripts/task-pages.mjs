import plans from '../ui/plans.config.mjs';

// One page for each job people search for, and the landing page's list of them. Each page opens its own tool
// and says how that tool really behaves, limits included. Add a job only when the app does it.
// `tool` is a name from TASKS in ui/home.mjs.
// The address people see, with a slash at the end. pages.yml passes the one set under Settings > Pages, so a custom
// domain needs no change here. GitHub reports it as http until Enforce HTTPS is on, but search engines need https.
export const HOME = 'https://simpleappslab.github.io/PdfStudioPro/';
export const siteAddress = given => given?.trim() ? new URL(given.trim().replace(/^http:/, 'https:').replace(/\/*$/, '/')).href : HOME;
export const SITE = siteAddress(process.env.PDFSTUDIO_SITE_URL);
/** Who publishes the app, as search engines and the footers name it. */
export const MAKER = 'BriskScalar';
export const MAKER_SITE = 'https://briskscalar.com/';
// The day the words on these pages last changed, for the sitemap. Change it together with them.
const UPDATED = '2027-01-01';
const APPLE = 'On an iPhone, choose Photo Library or Files when it asks where to look.';

export const tasks = [
  {
    file: 'merge-pdf.html', tool: 'merge', link: 'Merge PDF files', short: 'Combine several PDFs into one.',
    title: 'Merge PDF files free, without uploading them', description: 'Combine up to 50 PDFs into one file on your own phone or computer. Free, no account, nothing uploaded.',
    heading: 'Merge PDF files into one', intro: 'Pick the PDFs and get one file back. They are joined on your own device, so contracts, bank statements and ID copies never leave it.', button: 'Choose PDFs to merge',
    steps: ['Choose two or more PDFs.', 'Check the pages. Open Organize to move any that are out of place.', 'Tap Save.'],
    facts: ['Up to 50 files at a time, 50 MB in total.', 'If a file has a password, you type it once and choose a password for the merged PDF.', 'You can add photos or more pages afterwards.'],
    questions: [['How do I change the order?', 'Open Organize after merging and drag the pages where you want them. You can also turn, copy or delete pages there.'], ['Can I merge PDFs on my phone?', 'Yes, it is the same on Android and iPhone. Select several files in the picker before you confirm.']],
  },
  {
    file: 'compress-pdf.html', tool: 'compress', link: 'Compress a PDF', short: 'Make it small enough to send.',
    title: 'Compress PDF free, without uploading it', description: 'Make a PDF smaller for email or an upload form. Keep it sharp, or choose the resolution yourself. Works on your device.',
    heading: 'Compress a PDF', intro: 'For the email that bounced or the form with a size limit. Shrink the file on your own device, without sending it anywhere.', button: 'Choose a PDF to compress',
    steps: ['Choose the PDF.', 'Pick Lossless, or Raster for a much smaller file.', 'Tap Compress, then Save.'],
    facts: ['Lossless tidies the file and changes nothing you can see.', 'Raster turns every page into a picture. It shrinks scans the most, but text can no longer be selected and links stop working.', 'Raster lets you set 72 to 216 DPI and the picture quality, for up to 100 pages.'],
    questions: [['Why did my PDF hardly get smaller?', 'It was probably made efficiently already. Try Raster at 108 DPI, which helps most with scans and photos.'], ['Can I aim for an exact size, such as 200 KB?', 'Not directly. Use Raster, start at 108 DPI, and go down to 72 DPI if the file is still too large.']],
  },
  {
    file: 'jpg-to-pdf.html', tool: 'images', link: 'JPG to PDF', short: 'Turn photos into one PDF.',
    title: 'JPG to PDF free, without uploading your photos', description: 'Turn JPG and PNG photos into one PDF on your phone or computer. Free, no account, and your photos stay on your device.',
    heading: 'Turn JPG photos into a PDF', intro: 'Receipts, homework, an ID card for a form: pick the photos and get a single PDF, one photo on each page.', button: 'Choose photos',
    steps: ['Choose your JPG or PNG photos.', 'Put the pages in order with Organize if you need to.', 'Tap Save.'],
    facts: ['Up to 50 photos at a time, 50 MB in total.', 'Each page takes the shape of its photo, so nothing is cut off.', APPLE],
    questions: [['Is there a better way to photograph paper?', 'Yes. Scan finds the edges of the sheet with your camera, straightens it and cleans up shadows before making the PDF.'], ['Can I make the PDF smaller afterwards?', 'Yes. Open Tools, then Compress, and choose Raster.']],
  },
  {
    file: 'pdf-to-jpg.html', tool: 'export', link: 'PDF to JPG', short: 'Save a page as a picture.',
    title: 'PDF to JPG free, without uploading it', description: 'Save any PDF page as a JPG or PNG picture on your own device. Free and no account.',
    heading: 'Save a PDF page as a JPG', intro: 'Some places only take pictures. Open the PDF, go to the page you need and save it as a JPG or PNG.', button: 'Choose a PDF',
    steps: ['Choose the PDF.', 'Go to the page you want.', 'Tap Page JPEG or Page PNG.'],
    facts: ['JPG and PNG are saved one page at a time.', 'For every page at once, use Process many files on Home. It puts PNG pictures of up to 100 pages in a ZIP file.', 'Pictures are saved at 108 DPI, which suits screens and messages.'],
    questions: [['JPG or PNG?', 'JPG is smaller and right for photos and scans. PNG keeps small text and lines crisper.'], ['Can I get the words instead of a picture?', 'Yes. Document text, in the same place, saves all the words as a text file.']],
  },
  {
    file: 'pdf-to-word.html', tool: 'word', link: 'PDF to Word', short: 'Get the text into a document.',
    title: 'PDF to Word, without uploading your file', description: 'Turn the text of a PDF into an editable Word document on your own device. {{PRO_FREE}}, no account.',
    heading: 'Turn a PDF into a Word document', intro: 'Get the words out of a PDF and into a .docx you can edit in Word, Google Docs or Pages.', button: 'Choose a PDF to convert',
    steps: ['Choose the PDF.', 'Tap PDF to Word.', 'Open the .docx in your usual app.'],
    facts: ['You get the text as clean paragraphs. Pictures, columns and exact layout are not carried over.', ...(plans.trialUsesPerDay ? [`This is a Pro tool with ${plans.trialUsesPerDay} free uses a day, shared with the other Pro tools.`] : []), 'A scanned PDF has no text yet. Use Read scanned text first.'],
    questions: [['I only need to fix one line. Do I need Word?', 'No. Edit the PDF directly: tap the line and type. The page keeps its look.'], ['What about tables?', 'PDF to Excel, right beside it, saves tables as a spreadsheet file (CSV).']],
  },
  {
    file: 'edit-pdf.html', tool: 'edit', link: 'Edit a PDF', short: 'Change the words on the page.', shot: ['edit', 'On a phone, the monthly rent in a rental agreement is being changed to $1,190.'],
    title: 'Edit PDF text free, without uploading it', description: 'Tap a word, price or date in a PDF and type over it. Add text, highlights, pictures and notes. Free, on your own device.',
    heading: 'Edit the text in a PDF', intro: 'Tap the wrong date, price or name and type the right one. The page keeps its look, and the file stays on your device.', button: 'Choose a PDF to edit',
    steps: ['Choose the PDF.', 'Tap the text you want to change and type.', 'Tap Save.'],
    facts: ['New words use the document’s own font. If that font lacks a letter, the closest match is used.', 'You can also add text, highlights, drawings, shapes, pictures and notes.', 'Undo takes back any change until you close the file.'],
    questions: [['Why can’t I tap the text in my PDF?', 'It is probably a scan, which is a picture of text. You can cover the old words and write over them with Add text.'], ['Can I black something out for good?', 'Yes. Redact makes a copy without the words, so they cannot be copied or searched afterwards.']],
  },
  {
    file: 'sign-pdf.html', tool: 'sign', link: 'Sign a PDF', short: 'Add your signature and send it back.', shot: ['sign', 'A drawn signature on the tenant’s line of a rental agreement.'],
    title: 'Sign a PDF free, without uploading it', description: 'Draw, type or import your signature and place it on a PDF. Fill in the form too. Free, no account, nothing uploaded.',
    heading: 'Sign a PDF', intro: 'No printer needed. Draw your name with a finger, put it on the line and send the PDF back.', button: 'Choose a PDF to sign',
    steps: ['Choose the PDF.', 'Tap Add your signature, then draw it, type it or use a picture.', 'Move it onto the line and tap Save.'],
    facts: ['Your signature is kept on your device, ready for next time.', 'Forms can be filled in right on the page.', 'If you have a certificate file (.p12 or .pfx), you can seal the PDF with a digital ID as well.'],
    questions: [['Does a drawn signature count?', 'Many everyday agreements accept one, but the rules differ by country and document. Ask the person who sent it if you are not sure.'], ['Can the other person see that it was not changed later?', 'With a digital ID, yes: PDF readers can show whether the file changed after signing.']],
  },
  {
    file: 'split-pdf.html', tool: 'split', link: 'Split a PDF', short: 'Take out just the pages you need.',
    title: 'Split a PDF free, without uploading it', description: 'Pull pages out of a PDF or split it into single pages on your own device. Free and no account.',
    heading: 'Split a PDF or take out pages', intro: 'Send only the pages that matter. Type the page numbers and get them as a new PDF, or as one file each.', button: 'Choose a PDF to split',
    steps: ['Choose the PDF.', 'Type the pages, for example 1, 3-5.', 'Tap Extract for one new PDF, or Split for a file per page.'],
    facts: ['Split makes up to 20 files at a time. Extract has no such limit.', 'Extract and Split leave the open PDF as it is.', 'Prefer to see the pages? Organize lets you pick them by sight.'],
    questions: [['How do I remove one page?', 'Type its number and tap Delete, or select it in Organize. Then save.'], ['Can I split a PDF that has a password?', 'Yes, if you know the password. The app asks for it when you open the file.']],
  },
  {
    file: 'redact-pdf.html', tool: 'redact', link: 'Redact a PDF', short: 'Black out private details for good.',
    title: 'Redact a PDF free, without uploading it', description: 'Black out names, numbers and addresses in a PDF so they are really gone, not just covered. Free, and it happens on your own device.',
    heading: 'Redact private text in a PDF', intro: 'Hide an account number or an address before you share a file. The words are taken out of the copy you send, and the original never leaves your device.', button: 'Choose a PDF to redact',
    steps: ['Choose the PDF.', 'Type the words to hide and tap Find text regions, or tap Draw redaction and drag over them.', 'Check every marked area, then tap Export redacted copy.'],
    facts: ['The copy is rebuilt from pictures of the pages, so nothing is left under the black boxes.', 'Because of that, text in the copy can no longer be selected, and links and form fields stop working.', 'Hidden details such as the author’s name and attached files are left out of the copy too.', 'Detect sensitive text suggests emails, phone numbers and names. It can miss some, so read every page before you share.'],
    questions: [['Why not just draw a black box over the text?', 'A box only covers the words. Anyone can copy the text from under it, or move the box away. Redacting leaves nothing underneath.'], ['Does it work on a scanned PDF?', 'Yes. Draw over the parts to hide. To search a scan for words, use Recognize scans first.']],
  },
];

/** The address of a job's page, without .html. GitHub Pages serves edit-pdf.html at /edit-pdf. */
export const pathOf = task => task.file.replace(/\.html$/, '');
export const escape = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
// What search engines read about a page. "<" is escaped so that no text can end the script element early.
const graph = items => JSON.stringify({'@context': 'https://schema.org', '@graph': items}).replace(/</g, '\\u003c');
const faq = questions => ({'@type': 'FAQPage', mainEntity: questions.map(([name, text]) => ({'@type': 'Question', name, acceptedAnswer: {'@type': 'Answer', text}}))});
const taskData = task => graph([{'@type': 'BreadcrumbList', itemListElement: [
  {'@type': 'ListItem', position: 1, name: 'Pagebrisk PDF', item: SITE}, {'@type': 'ListItem', position: 2, name: task.link, item: SITE + pathOf(task)}]}, faq(task.questions)]);

/** The front page's data. Its questions are read from the finished page, so both always say the same. */
export function welcomeData(html, email) {
  const plain = text => text.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&quot;/g, '"').replace(/&amp;/g, '&').trim();
  const questions = [...html.matchAll(/<details><summary>([\s\S]*?)<\/summary><p>([\s\S]*?)<\/p><\/details>/g)].map(([, question, answer]) => [plain(question), plain(answer)]);
  if (!questions.length) throw Error('The landing page lost its questions.');
  const publisher = {'@id': MAKER_SITE + '#organization'};
  return graph([
    {'@type': 'Organization', ...publisher, name: MAKER, url: MAKER_SITE, ...(email ? {email} : {})},
    {'@type': 'WebSite', '@id': SITE + '#website', name: 'Pagebrisk PDF', alternateName: 'Pagebrisk PDF by ' + MAKER, url: SITE, publisher},
    {'@type': 'SoftwareApplication', '@id': SITE + '#app', name: 'Pagebrisk PDF', url: SITE, image: SITE + 'assets/welcome/share.jpg',
      description: plain(/<meta name="description" content="([^"]*)"/.exec(html)[1]),
      applicationCategory: 'UtilitiesApplication', operatingSystem: 'Web, Android, iOS, Windows, macOS, Linux',
      offers: {'@type': 'Offer', price: '0', priceCurrency: 'USD'}, publisher},
    faq(questions),
  ]);
}

export const taskList = (except = null) => tasks.filter(task => task !== except)
  .map(task => `<li><a href="${pathOf(task)}"><strong>${escape(task.link)}</strong><span>${escape(task.short)}</span></a></li>`).join('\n');

export const taskPage = task => `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'">
  <title>${escape(task.title)} | Pagebrisk PDF</title>
  <meta name="description" content="${escape(task.description)}">
  <meta name="robots" content="index, follow">
  <link rel="canonical" href="${SITE + pathOf(task)}">
  <meta name="theme-color" content="#4338c9">
  <meta property="og:type" content="website">
  <meta property="og:url" content="${SITE + pathOf(task)}">
  <meta property="og:title" content="${escape(task.title)}">
  <meta property="og:description" content="${escape(task.description)}">
  <meta property="og:image" content="${SITE}assets/welcome/share.jpg">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="manifest" href="app.webmanifest">
  <link rel="icon" type="image/svg+xml" href="assets/pdf-studio-mark.svg">
  <link rel="apple-touch-icon" href="assets/icon-180.png">
  <link rel="preload" href="assets/fonts/schibsted-grotesk.woff2" as="font" type="font/woff2" crossorigin>
  <script src="welcome.js"></script>
  <link rel="stylesheet" href="welcome.css">
  <script type="application/ld+json">${taskData(task)}</script>
</head>
<body>
  <a class="skip" href="#main">Skip to the page</a>
  <div class="hero">
    <header class="wrap top">
      <a class="brand" href="./"><img src="assets/pdf-studio-mark.svg" alt="" width="36" height="36">Pagebrisk PDF</a>
      <nav aria-label="Page"><a href="./#get">Get the app</a></nav>
    </header>
    <div class="wrap hero-body task-body">
      <div class="hero-copy">
        <h1>${escape(task.heading)}</h1>
        <p>${escape(task.intro)}</p>
        <div class="actions">
          <div class="drop">
            <a class="button light" data-choose data-tool="${task.tool}" href="app.html#tool=${task.tool}">${escape(task.button)}</a>
            <span class="drop-hint">or drop ${['merge', 'images'].includes(task.tool) ? 'them' : 'it'} anywhere on this page</span>
          </div>
        </div>
        <p class="choose-note" id="choose-note" role="alert"></p>
      </div>
      <ol class="steps">
        ${task.steps.map(step => `<li>${escape(step)}</li>`).join('\n        ')}
      </ol>
    </div>
  </div>
  <main id="main">
    <section class="wrap facts${task.shot ? ' with-shot' : ''}" aria-labelledby="facts-title">
      <div>
        <h2 id="facts-title">Good to know</h2>
        <ul>
          ${task.facts.map(fact => `<li>${escape(fact)}</li>`).join('\n          ')}
          <li>The PDF is worked on in your browser or app and is never sent to us.</li>
        </ul>
      </div>${task.shot ? `
      <img src="assets/welcome/${task.shot[0]}.webp" width="780" height="1560" loading="lazy" alt="${escape(task.shot[1])}">` : ''}
    </section>
    <section class="wrap questions task-questions" aria-labelledby="questions-title">
      <h2 id="questions-title">Questions</h2>
      <div>
        ${task.questions.map(([question, answer]) => `<h3>${escape(question)}</h3>\n        <p>${escape(answer)}</p>`).join('\n        ')}
      </div>
    </section>
    <section class="tasks" aria-labelledby="more-title">
      <div class="wrap">
        <h2 id="more-title">Other things you can do</h2>
        <ul>
${taskList(task)}
        </ul>
      </div>
    </section>
  </main>
  <footer>
    <div class="wrap">
      <p>Works on Android, iPhone and computers</p>
      <nav aria-label="Footer"><a href="./">Home</a><a href="./#get">Get the app</a>{{LEGAL_LINKS}}</nav>
      {{MAKER_LINE}}
    </div>
  </footer>
</body>
</html>
`;

/** The pages people search for, and `more`: the policies. The editor itself and the page about deleting an account
 * stay out. They are for people who are already here, and links lead to them. */
export const sitemap = (more = []) => '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
  + [['', '1.0'], ...tasks.map(task => [pathOf(task), '0.8']), ...more.map(file => [file, '0.3'])]
    .map(([address, priority]) => `  <url><loc>${SITE + address}</loc><lastmod>${UPDATED}</lastmod><priority>${priority}</priority></url>\n`).join('') + '</urlset>\n';
export const robots = `User-agent: *\nAllow: /\n\nSitemap: ${SITE}sitemap.xml\n`;
