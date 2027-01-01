# PdfStudioPro

Pagebrisk PDF is a private, on-device PDF editor for the web, Android and iOS. The PDF engine is built from `simpleappslab/note-studio-pro` at a pinned commit (`engine-version.txt`; change it in a pull request to take a newer engine); this repository adds the workspace layer (`ui/`), the Pro tools and the app packaging.

## Editing on the page

The engine from note-studio-pro still owns the document, undo and file operations. On top of it:

- `ui/viewer.mjs` shows all pages in one scroll, with sharp zoom, pinch, text selection, links and search. Only pages near the screen are drawn.
- `ui/editor.mjs` adds text, drawings, shapes, highlights, images, signatures and notes, and changes the document's own text and images. Forms are filled in on the page.
  - Added objects are saved as standard PDF annotations, so other apps show them. A private `PDFStudioPro` record in each one lets this app open it again for editing (`ui/annot-core.mjs`).
  - Existing text is rewritten in the page content with the font already in the file. When that font lacks a letter, a close match is used (`ui/content-core.mjs`).
- `ui/organizer.mjs` arranges pages: select, drag, rotate, duplicate, delete, extract, and insert PDFs or images.
- `ui/essentials.mjs` handles printing, keyboard shortcuts (press `?`), recovery of unsaved work, and installing. Drafts stay in IndexedDB on the device, and password-protected files are never kept.
- `ui/sw.js` makes the app work offline. The build fills in the file list, and large extras such as OCR models are kept after their first use.

## Pro tools

`ui/pro-tools.mjs` adds a **Pro tools** panel and a **Go Pro** upgrade dialog:

- Page numbers, headers and footers with `{page}`, `{total}`, `{date}`, `{file}` and Bates numbering
- Stamps (Approved, Draft, Confidential, Paid, Rejected, Received or custom)
- Insert blank page, duplicate page and crop margins
- PDF to Word (.docx) and PDF to Excel (CSV), all on the device

`trialUsesPerDay` in `ui/plans.config.mjs` is 0 for now: nothing is for sale, so these tools are free without a limit and the **Go Pro** button, prices and Pro labels stay hidden. Set it above 0, with a checkout link for each plan, to give free users that many Pro uses a day. A licence key unlocks Pro permanently on that device.

## Google Drive

`ui/drive.mjs` saves the open PDF to the person's own Google Drive, and opens one from it. Files go straight between their device and Google, and the app can reach only files it saved itself or that the person picked in Google's file chooser (`drive.file`). The chooser runs in its own window (`ui/drive-pick.html`), so Google's scripts never load next to an open PDF. Saving stays hidden until this is done once:

1. In Google Cloud, create a project, turn on the **Google Drive API** and fill in the consent screen with the scope `.../auth/drive.file`.
2. Create an OAuth client of type **Web application** with the redirect URL `https://<your site>/drive.html`.
3. In this repository, add its client id as the variable `PDFSTUDIO_GOOGLE_CLIENT_ID` (**Settings → Secrets and variables → Actions → Variables**) and run **Publish Pagebrisk**. The client secret is not needed, and must not go there.

Opening from Drive needs two more things:

1. In the same Google Cloud project, turn on the **Google Picker API** and create an **API key**. Limit it to the Google Picker API, and to the websites `https://<your site>/*` and `https://docs.google.com/*`.
2. Add the key as the variable `PDFSTUDIO_GOOGLE_API_KEY` and run **Publish Pagebrisk**. The key is public: every visitor's browser sees it.

The phone app has its own way to do this, in `expo-app/README.md`.

## Home, themes and command bar

`ui/home.mjs` (with pure helpers in `ui/home-core.mjs`) adds:

- A **Home** screen: today's greeting, a daily streak, quick actions (Edit, Fill & sign, Photos to PDF, Convert, Compress, Merge, Compare, Batch) and recent files. Recent files are kept in IndexedDB on the device only (files up to 30 MB; larger ones keep just their name). On phones the last file sits on the top card, the next two come above the tools, and Open, Scan and Search are in the bottom bar.
- **Five themes**: Light, Dark, High contrast, Paper and Ocean, plus *Match my device*. Pick one from the theme button in the header, the Home screen or the command bar. Tokens live at the end of `ui/workspace.css`.
- A **command bar** on Ctrl K / ⌘K that searches every action and theme.

## Scanner

`ui/scanner.mjs` (maths in `ui/scan-core.mjs`) turns the camera into a document scanner: it finds the page in the live picture, captures it automatically once the page holds still, straightens it, cleans it up (Auto, Black & white, Grey or Original) and saves all pages as one PDF. Photos can be imported instead of using the camera. If the camera was refused or its permission is taken away, the scanner asks again; when the browser no longer shows the question, it lists the steps to turn the camera back on. Everything happens on the device.

## On phones

`ui/touch.mjs` and `ui/touch.css` hold what makes the app work by hand, on the website too: swipe a recent file to remove it, press and hold it for more, double tap a page to zoom, one step back at a time, and sharing. iPhone browsers get a short guide to **Add to Home Screen**.

`mobile/` wraps the finished site with Capacitor into an Android and an iPhone app:

- `native.js` runs only in the apps. **Save** keeps the file in the phone's Files app (On My iPhone › Pagebrisk PDF, or Documents › Pagebrisk PDF on Android) and saves over the same copy next time. **Share** and **Print** use the phone's own screens, and the Android Back button and a swipe from the left edge on iPhone go one step back.
- `native/` holds the small native parts that receive PDFs from *Open with* and *Share* in other apps. `configure.mjs` puts them, the permissions and the icons into the project that `cap add` makes. The `android/` and `ios/` folders are not committed.
- `.github/workflows/mobile.yml` builds both apps and tests them on an Android emulator and an iPhone simulator (`tests/app/`). Its artifacts are an Android APK, a simulator app and an unsigned iPhone `.ipa`.

On `main`, the workflow then releases both apps on GitHub and refreshes the landing page, which links to them. This needs one repository secret, `ANDROID_SIGNING_KEY`: a PKCS12 key file with the password `pdfstudiopro`, in base64. Keep a copy somewhere safe. Android installs an update only when it is signed with the same key, so if it is lost, people have to remove the app before they can install a newer one. Without the secret the apps are still built and tested, but not released.

The `.ipa` has to be signed with an Apple account before an iPhone accepts it, so the landing page tells iPhone visitors to add the website to their Home Screen. Store releases need an Apple Developer account and a Google Play account.

## Phone app

`expo-app/` is a separate phone app made with React Native and Expo, with its own screens. See [its README](expo-app/README.md).

## Landing page

`ui/welcome.html` (with `welcome.css` and `welcome.js`) is the front page of the site, in the theme chosen in the app. The app itself is at `/app.html`, and the old `/welcome.html` leads to the front page. `scripts/package-pdf-site.mjs` fills in the download links from `APP_FILES`, and leaves them out while nothing has been released. `scripts/task-pages.mjs` holds one page for each job people search for (merge, compress, JPG to PDF and so on), and each opens its own tool. Add a job there only when the app really does it. The pages live at clean addresses such as `/edit-pdf`, and a file chosen on one opens in its tool. Change `UPDATED` in that file when the words on the site change: the sitemap shows it as the last change. The build also writes `sitemap.xml` and `robots.txt`, and the data search engines read, with its questions taken from the page itself. To follow the site in Google Search Console, add it there as the URL prefix, which is the site's full address, choose the HTML tag method, put the code inside `content="…"` in a repository variable named `GOOGLE_SITE_VERIFICATION`, publish, and then submit `sitemap.xml`.

The links for search engines and the sitemap use the address set under **Settings › Pages**. After changing the custom domain there, run the **Publish Pagebrisk** workflow once. Files and settings are kept by the browser for each address, so they do not move to a new one.

The pictures come from the real app: run `scripts/render-welcome-shots.mjs` after changing how the app looks.

The logo is `ui/assets/pdf-studio-mark.svg`. After changing it, run `node scripts/render-app-icons.cjs` to redraw every site and phone app icon, then the pictures above.

To build locally, package the site first, then in `mobile/`: `npm ci && npm run stage && npx cap add android && node configure.mjs android && npx cap open android` (or `ios` on a Mac).

## Privacy policy and terms

The words are in `ui/legal/privacy.md` and `ui/legal/terms.md`, and `scripts/legal-pages.mjs` turns them into `/privacy.html` and `/terms.html`. They use `ui/legal.config.mjs` and `supportEmail` in `ui/plans.config.mjs`. Without a support address or a date, the build leaves out both pages and the links to them. The name, address and courts are optional while it is free.

Parts between `{{#accounts}}` and `{{/accounts}}` appear only when `PDFSTUDIO_SUPABASE_URL` is set, together with `/delete-account.html`, the page Google Play asks for. On the day you turn accounts on, set that day as `effective` in `ui/legal.config.mjs`. The text names Google and email sign-in, Resend for the codes and a server in Ireland, so check it before choosing another region or email service, or adding Apple sign-in. The build stops if signing requests or Office files are switched on, because the text says that we never receive a PDF.

Update the text, and its date, before changing what the website or the phone app keeps, sends or asks for.

## Digital ID signing

`ui/signing.mjs` (logic in `ui/sign-core.mjs`) signs the open PDF with a certificate from a `.p12`/`.pfx` digital ID, or with a self-made test ID it can create. It adds a visible stamp and a detached PKCS#7 SHA-256 signature (`adbe.pkcs7.detached`) covering the whole file, checks it, then saves a signed copy. The ID and its password never leave the device. Trusted timestamps (TSA) and long-term validation need a network service and are not included yet. node-forge is copied from the root `node_modules` into `vendor/` when packaging.

## Turning on payments

1. Run `npm run license:init`. It writes `license-private.pem` (git-ignored, back it up and keep it secret) and prints a public key.
2. Paste that key into `ui/plans.config.mjs` as `licensePublicKey`, and paste your checkout links (Stripe Payment Links, Lemon Squeezy, Paddle or Razorpay) into each plan.
3. After each sale, issue a key with `npm run license:issue -- pro <order-id> 365` (or `lifetime <order-id>`) and email it to the customer. Most checkout tools can run this automatically from a webhook later.

Licence keys are Ed25519-signed and checked offline, so the app still needs no server. Client-side checks can be bypassed by a determined user; anything that costs you money to run (AI, cloud storage, e-sign) should be checked on a server.

## Tests

`npm run e2e` drives the finished site in Chromium. Build it first, then set `SITE` to the `pdf-site` folder and have Playwright installed. The same tests run on every pull request and before every publish.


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
