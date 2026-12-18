# PdfStudioPro

PDF Studio Pro is a private, on-device PDF editor for the web, Android and iOS. The PDF engine is built from `simpleappslab/note-studio-pro` at a pinned commit; this repository adds the workspace layer (`ui/`), the Pro tools and the app packaging.

## Pro tools

`ui/pro-tools.mjs` adds a **Pro tools** panel and a **Go Pro** upgrade dialog:

- Page numbers, headers and footers with `{page}`, `{total}`, `{date}`, `{file}` and Bates numbering
- Stamps (Approved, Draft, Confidential, Paid, Rejected, Received or custom)
- Insert blank page, duplicate page and crop margins
- PDF to Word (.docx) and PDF to Excel (CSV), all on the device

Free users get a few Pro uses a day (`trialUsesPerDay`). A licence key unlocks Pro permanently on that device.

## Turning on payments

1. Run `npm run license:init`. It writes `license-private.pem` (git-ignored, back it up and keep it secret) and prints a public key.
2. Paste that key into `ui/plans.config.mjs` as `licensePublicKey`, and paste your checkout links (Stripe Payment Links, Lemon Squeezy, Paddle or Razorpay) into each plan.
3. After each sale, issue a key with `npm run license:issue -- pro <order-id> 365` (or `lifetime <order-id>`) and email it to the customer. Most checkout tools can run this automatically from a webhook later.

Licence keys are Ed25519-signed and checked offline, so the app still needs no server. Client-side checks can be bypassed by a determined user; anything that costs you money to run (AI, cloud storage, e-sign) should be checked on a server.

## Tests

`npm install && npm test` runs the unit tests for the Pro helpers.
