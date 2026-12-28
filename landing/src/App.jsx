import Aurora from './bits/Aurora.jsx';
import BlurText from './bits/BlurText.jsx';
import GradientText from './bits/GradientText.jsx';
import ShinyText from './bits/ShinyText.jsx';
import SpotlightCard from './bits/SpotlightCard.jsx';

// The app lives one folder up: this page is served at /landing/.
const APP = '../';
const SAMPLE = '../#sample';
const PHONE_APPS = '../welcome.html#get';

function Mark({ size = 36 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="15" fill="#2E2896" />
      <path d="M21 12h17l10 10v28a3 3 0 0 1-3 3H21a3 3 0 0 1-3-3V15a3 3 0 0 1 3-3z" fill="#fff" />
      <path d="M38 12v7a3 3 0 0 0 3 3h7z" fill="#F0653F" />
      <rect x="24" y="29" width="16" height="3.5" rx="1.75" fill="#2E2896" />
      <rect x="24" y="36" width="12" height="3.5" rx="1.75" fill="#2E2896" />
      <rect x="24" y="43" width="7" height="3.5" rx="1.75" fill="#2E2896" />
      <rect x="33.5" y="41" width="3" height="8" rx="1.5" fill="#F0653F" />
    </svg>
  );
}

const tools = [
  ['Redaction', 'Find emails, phone numbers, names, IDs and your own patterns. The words are taken out of the file, not just hidden.'],
  ['Clean before you share', 'Strip metadata, scripts, attachments, links and hidden fields, then get a report of what was removed.'],
  ['Passwords and compression', 'Lock a PDF with a password or remove one. Shrink files without losing quality.'],
  ['Edit, sign and watermark', 'Add text, signatures and watermarks with exact colour, size and placement.'],
  ['Organize pages', 'Extract, split, rotate, reorder or delete pages by range, like 1,3-5.'],
  ['Merge, compare, batch', 'Combine files, turn images into a PDF, and compare two versions.'],
  ['OCR in English and Hindi', 'Make scans searchable, or export the recognised text.'],
  ['Forms', 'Fill, draw, flatten or reset fields. Import and export form data as JSON.'],
  ['Bookmarks and export', 'Build a bookmark outline, then save pages as PNG, JPEG or plain text.']
];

const promises = [
  ['Processed in your browser', 'Editing, signing, redaction and OCR run on your device. Your PDF is read from disk and written back to disk.'],
  ['Works offline', 'Once the editor has loaded, you can turn off Wi-Fi and keep working.'],
  ['No trackers, no analytics', 'The editor carries no tracking scripts and keeps no record of what you open.'],
  ['Open source', 'The code is on GitHub, so anyone can check these claims.']
];

const steps = [
  ['Open a PDF', 'Choose a file or drag it in. It is read on your device, not sent anywhere.'],
  ['Pick a tool', 'Edit, organize or review from the side panel.'],
  ['Save a copy', 'Save to your device, or Save As to keep the original untouched.']
];

function EditorPreview() {
  return (
    <div className="preview" aria-hidden="true">
      <div className="preview-bar">
        <span className="dots"><i /><i /><i /></span>
        <span className="preview-tabs"><b>Merge</b><b>Compare</b><b className="on">Save</b></span>
      </div>
      <div className="preview-body">
        <div className="thumbs"><i className="on" /><i /><i /></div>
        <div className="sheet">
          <i style={{ width: '55%', height: 14, background: '#14132B' }} />
          <i style={{ width: '100%' }} />
          <i style={{ width: '92%' }} />
          <span className="row"><i style={{ width: '30%' }} /><i className="redact" /><i style={{ width: '20%' }} /></span>
          <i style={{ width: '86%' }} />
          <div className="sign">
            <small>Signature</small>
            <svg width="120" height="28" viewBox="0 0 120 28"><path d="M4 20c10-14 16-14 14 0s10-12 18-8 4 10 14 2 12-10 20-4 16 8 26-2" fill="none" stroke="#14132B" strokeWidth="2.5" strokeLinecap="round" /></svg>
          </div>
          <i style={{ width: '70%' }} />
        </div>
      </div>
      <div className="preview-status"><span />Ready · Your files stay on this device</div>
    </div>
  );
}

export default function App() {
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <div className="hero-wrap">
        <div className="aurora" aria-hidden="true">
          <Aurora colorStops={['#3F37C9', '#F0653F', '#7B61FF']} amplitude={1.1} blend={0.55} speed={0.6} mouseInteraction={false} />
        </div>
        <header className="wrap header">
          <a className="brand" href={APP}><Mark /><span>PDF Studio <em>Pro</em></span></a>
          <nav aria-label="Main">
            <a href="#privacy">Privacy</a>
            <a href="#tools">Tools</a>
            <a href="#how">How it works</a>
            <a className="button small" href={APP}>Open the editor</a>
          </nav>
        </header>

        <main id="main">
          <section className="wrap hero">
            <div className="hero-copy">
              <div className="chips">
                {['On-device', 'Works offline', 'Open source'].map(word => (
                  <span className="chip" key={word}><ShinyText text={word} color="#D9D6FF" shineColor="#FFFFFF" speed={3} /></span>
                ))}
              </div>
              <h1>
                <BlurText text="Your PDFs never" delay={80} animateBy="words" direction="top" className="blur-line" />
                <GradientText colors={['#B4AEFF', '#FFB199', '#B4AEFF']} animationSpeed={6} className="grad-line">leave your device.</GradientText>
              </h1>
              <p className="lead">Edit, sign, redact and convert right in your browser. No upload, no account, nothing stored on a server. Free.</p>
              <div className="actions">
                <a className="button" href={APP}>Choose a PDF</a>
                <a className="button ghost" href={SAMPLE}>Try a sample</a>
              </div>
            </div>
            <EditorPreview />
          </section>
        </main>
      </div>

      <section className="trust">
        <div className="wrap trust-grid">
          <div><strong>Runs in your browser</strong><span>Nothing to install.</span></div>
          <div><strong>Nothing uploaded</strong><span>Editing happens on your device.</span></div>
          <div><strong>No account</strong><span>Open a PDF and start.</span></div>
          <div><strong>Free to use</strong><span>Every tool included.</span></div>
        </div>
      </section>

      <section id="privacy" className="wrap block">
        <div className="privacy">
          <div className="privacy-copy">
            <span className="eyebrow">How we keep it private</span>
            <h2>No server copy means nothing to leak.</h2>
            <p>Contracts, payslips, ID scans. PDF Studio Pro opens and saves them inside your browser, so your files never pass through our hands.</p>
            <p className="fine">Two optional features, asking others to sign and turning Office files into PDFs, use our server. They tell you before anything is sent.</p>
          </div>
          <div className="promises">
            {promises.map(([title, text]) => (
              <SpotlightCard key={title} className="promise" theme="dark" spotlightColor="rgba(255, 177, 153, 0.22)">
                <strong>{title}</strong>
                <span>{text}</span>
              </SpotlightCard>
            ))}
          </div>
        </div>
      </section>

      <section id="tools" className="wrap block">
        <div className="intro">
          <h2>Share PDFs without leaking what's hidden in them</h2>
          <p>Redact, clean and lock files before they go out, plus every everyday PDF tool, in one private workspace.</p>
        </div>
        <div className="grid">
          {tools.map(([title, text]) => (
            <SpotlightCard key={title} className="tool" theme="light" spotlightColor="rgba(63, 55, 201, 0.18)">
              <h3>{title}</h3>
              <p>{text}</p>
            </SpotlightCard>
          ))}
        </div>
      </section>


      <section id="how" className="wrap block">
        <h2>Three steps, no sign-up</h2>
        <ol className="steps">
          {steps.map(([title, text], i) => (
            <li key={title}><span>0{i + 1}</span><h3>{title}</h3><p>{text}</p></li>
          ))}
        </ol>
      </section>

      <section className="wrap block">
        <div className="drop">
          <h2>Open a PDF. It stays with you.</h2>
          <p>No upload, no account, no copy on anyone's server. Prefer an app? <a href={PHONE_APPS}>Get it for your phone</a>.</p>
          <div className="actions center">
            <a className="button" href={APP}>Choose a PDF</a>
            <a className="button ghost dark" href={SAMPLE}>Try a sample</a>
          </div>
        </div>
      </section>

      <footer className="wrap footer">
        <span>PDF Studio Pro by Simple Apps Lab</span>
        <a href="https://github.com/simpleappslab/PdfStudioPro">Source on GitHub</a>
      </footer>
    </>
  );
}
