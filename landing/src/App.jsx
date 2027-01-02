import Aurora from './bits/Aurora.jsx';
import BlurText from './bits/BlurText.jsx';
import GradientText from './bits/GradientText.jsx';
import ShinyText from './bits/ShinyText.jsx';
import SpotlightCard from './bits/SpotlightCard.jsx';

// This page is served at /landing/. The app is ../app.html and the front page ../
const APP = '../app.html';
const SAMPLE = '../app.html#sample';
const PHONE_APPS = '../#get';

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
  ['Edit, sign and watermark', 'Add text, signatures and watermarks with exact colour, size and placement.'],
  ['Organize pages', 'Extract, split, rotate, reorder or delete pages by range, like 1,3-5.'],
  ['Merge, compare, batch', 'Combine files, turn images into a PDF, and compare two versions.'],
  ['Compress', 'Lossless or smaller lossy compression, on your device.'],
  ['OCR in English and Hindi', 'Make scans searchable, or export the recognised text.'],
  ['Forms', 'Fill, draw, flatten or reset fields. Import and export form data as JSON.'],
  ['Bookmarks and export', 'Build a bookmark outline, then save pages as PNG, JPEG or plain text.']
];

const promises = [
  ['Your files stay on your device', 'Every PDF is read from your disk and saved back to your disk. It never passes through our hands.'],
  ['Your personal information stays private', 'No account, no email, no name. We collect nothing that could tell us who you are.'],
  ['No trackers, no analytics', 'The editor carries no tracking scripts and keeps no record of what you open.'],
  ['Works offline', 'Once it has loaded, turn off Wi-Fi and keep working. Nothing needs the internet.']
];

const icon = d => <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#3F37C9" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>;
const security = [
  [icon(<><path d="M3 3l18 18" /><path d="M10.6 6.1A9.8 9.8 0 0 1 12 6c5 0 9 6 9 6a16 16 0 0 1-2.6 3.2M6.2 6.9C4.1 8.4 3 12 3 12s4 6 9 6c1.4 0 2.7-.4 3.8-1" /></>), 'True redaction', 'Names, emails, phone numbers and IDs are removed from the file itself, not just covered with a black box. You review every match first.'],
  [icon(<><path d="M12 3l7 3v5c0 4.5-3 8.5-7 10-4-1.5-7-5.5-7-10V6z" /><path d="M9 12l2 2 4-4" /></>), 'Hidden data cleaned', 'Strip metadata, scripts, attachments, links and hidden form values, then get a report of what was removed.'],
  [icon(<><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></>), 'Password protection', 'Lock a PDF with a password or remove one. Password-protected files are never kept in your recent files or drafts.'],
  [icon(<><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="M14 6l4 4" /></>), 'Digital signatures', 'Sign with your own digital ID. The ID and its password never leave your device.'],
  [icon(<><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M8 4v5h8V4" /><path d="M8 20v-6h8v6" /></>), 'Drafts stay local', 'Unsaved work is kept only in your browser on this device, so you can recover it without an account.'],
  [icon(<><path d="M8 8l-4 4 4 4" /><path d="M16 8l4 4-4 4" /><path d="M14 5l-4 14" /></>), 'Open source', 'The code is public on GitHub, so anyone can check that these promises hold.']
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
            <a href="#security">Security</a>
            <a href="#tools">Tools</a>
            <a href="#how">How it works</a>
            <a className="button small" href={APP}>Open the editor</a>
          </nav>
        </header>

        <main id="main">
          <section className="wrap hero">
            <div className="hero-copy">
              <div className="chips">
                {['Private by design', 'On-device editing', 'No account, no tracking'].map(word => (
                  <span className="chip" key={word}><ShinyText text={word} color="#D9D6FF" shineColor="#FFFFFF" speed={3} /></span>
                ))}
              </div>
              <h1>
                <BlurText text="Your PDFs and personal data" delay={80} animateBy="words" direction="top" className="blur-line" />
                <GradientText colors={['#B4AEFF', '#FFB199', '#B4AEFF']} animationSpeed={6} className="grad-line">stay on your device.</GradientText>
              </h1>
              <p className="lead">Edit, sign, redact and compress PDFs right in your browser. Your files are never sent to our servers, and nothing about you is collected.</p>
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
          <div><strong>Never sent to a server</strong><span>Your PDF is processed in your browser.</span></div>
          <div><strong>No personal data collected</strong><span>No account, no email, no name.</span></div>
          <div><strong>No trackers or analytics</strong><span>Nobody watches what you open.</span></div>
          <div><strong>Open source</strong><span>Anyone can check the code.</span></div>
        </div>
      </section>

      <section id="privacy" className="wrap block">
        <div className="privacy">
          <div className="privacy-copy">
            <span className="eyebrow">Privacy first</span>
            <h2>Your files are never sent to our servers.</h2>
            <p>Contracts, payslips, medical letters, ID scans. PDF Studio Pro opens, edits and saves them inside your browser. There is no server copy, so there is nothing for anyone to leak, sell or hand over.</p>
            <p className="fine">Two optional features, asking others to sign and turning Office files into PDFs, use our server. They tell you before anything is sent, and you can use everything else without them.</p>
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

      <section id="security" className="wrap block">
        <div className="intro">
          <span className="eyebrow light">Security built in</span>
          <h2>Protect what is inside the file, not just the file</h2>
          <p>Sensitive details often hide in places you cannot see. These tools find them and take them out before a PDF goes anywhere.</p>
        </div>
        <div className="grid">
          {security.map(([art, title, text]) => (
            <SpotlightCard key={title} className="tool" theme="light" spotlightColor="rgba(63, 55, 201, 0.18)">
              {art}
              <h3>{title}</h3>
              <p>{text}</p>
            </SpotlightCard>
          ))}
        </div>
      </section>

      <section id="tools" className="wrap block">
        <div className="intro">
          <h2>Every everyday PDF tool, just as private</h2>
          <p>Each one runs on your device, with the same promise: your file stays with you.</p>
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
