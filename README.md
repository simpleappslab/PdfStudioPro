# PdfStudioPro

PDF Studio Pro is a private, on-device PDF editor for the web, Android and iOS. The PDF engine is built from `simpleappslab/note-studio-pro` at a pinned commit; this repository adds the workspace layer (`ui/`), the Pro tools and the app packaging.

## Pro tools

`ui/pro-tools.mjs` adds a **Pro tools** panel and a **Go Pro** upgrade dialog:

- Page numbers, headers and footers with `{page}`, `{total}`, `{date}`, `{file}` and Bates numbering
- Stamps (Approved, Draft, Confidential, Paid, Rejected, Received or custom)
- Insert blank page, duplicate page and crop margins
- PDF to Word (.docx) and PDF to Excel (CSV), all on the device

Free users get a few Pro uses a day (`trialUsesPerDay`). A licence key unlocks Pro permanently on that device.

## Home, themes and command bar

`ui/home.mjs` (with pure helpers in `ui/home-core.mjs`) adds:

- A **Home** screen: today's greeting, a daily streak, quick actions (Edit, Fill & sign, Photos to PDF, Convert, Compress, Merge, Compare, Batch) and recent files. Recent files are kept in IndexedDB on the device only (files up to 30 MB; larger ones keep just their name).
- **Five themes**: Light, Dark, High contrast, Paper and Ocean, plus *Match my device*. Pick one from the theme button in the header, the Home screen or the command bar. Tokens live at the end of `ui/workspace.css`.
- A **command bar** on Ctrl K / ⌘K that searches every action and theme.

## Scanner

`ui/scanner.mjs` (maths in `ui/scan-core.mjs`) turns the camera into a document scanner: it finds the page in the live picture, captures it automatically once the page holds still, straightens it, cleans it up (Auto, Black & white, Grey or Original) and saves all pages as one PDF. Photos can be imported instead of using the camera. Everything happens on the device. The mobile workflow adds the Android `CAMERA` permission and the iOS camera usage text.

## Digital ID signing

`ui/signing.mjs` (logic in `ui/sign-core.mjs`) signs the open PDF with a certificate from a `.p12`/`.pfx` digital ID, or with a self-made test ID it can create. It adds a visible stamp and a detached PKCS#7 SHA-256 signature (`adbe.pkcs7.detached`) covering the whole file, checks it, then saves a signed copy. The ID and its password never leave the device. Trusted timestamps (TSA) and long-term validation need a network service and are not included yet. node-forge is copied from the root `node_modules` into `vendor/` when packaging.

## Turning on payments

1. Run `npm run license:init`. It writes `license-private.pem` (git-ignored, back it up and keep it secret) and prints a public key.
2. Paste that key into `ui/plans.config.mjs` as `licensePublicKey`, and paste your checkout links (Stripe Payment Links, Lemon Squeezy, Paddle or Razorpay) into each plan.
3. After each sale, issue a key with `npm run license:issue -- pro <order-id> 365` (or `lifetime <order-id>`) and email it to the customer. Most checkout tools can run this automatically from a webhook later.

Licence keys are Ed25519-signed and checked offline, so the app still needs no server. Client-side checks can be bypassed by a determined user; anything that costs you money to run (AI, cloud storage, e-sign) should be checked on a server.

## Tests

`npm install && npm test` runs the unit tests for the Pro and Home helpers.

## Request signatures and Office to PDF

**Request signatures** sends the open PDF to one or more people by email. The sender adds signers,
places signature, initials, date, name, text and checkbox fields (a signature and date for each
person are placed for them), and chooses whether people sign in order. Signers open `sign.html`
from the email, draw or type their signature and finish; no account is needed. When everyone has
signed, all of them get the completed PDF with a certificate of completion page. **Waiting on
others** on Home shows each request, with Remind, Cancel and Open signed PDF.

**Office to PDF** turns Word, Excel, PowerPoint and OpenDocument files into PDFs and opens the result.

Both use a free-tier backend (Supabase, Resend and Gotenberg on Cloud Run) and stay hidden until it
is set up. Setup steps are in [backend/README.md](backend/README.md).
