# PDF Studio Pro phone app

A phone app for reading, marking up, signing, scanning and arranging PDFs, made with React Native and Expo. It is separate from the website: it has its own screens, and shares only the PDF logic in `../ui/*-core.mjs`.

## Run it on your phone

1. Install Node 22 or newer on a computer, and **Expo Go** from the App Store or Play Store on the phone.
2. Create a free account at expo.dev and sign in to it in Expo Go.
3. In this folder:

   ```sh
   npm install
   npx expo login
   npx expo start
   ```

4. Scan the code it shows with the iPhone camera, or inside Expo Go on Android. Phone and computer need the same Wi-Fi. If they cannot find each other, use `npx expo start --tunnel`.

Everything works there without any other account, except signing in and Google Drive.

## How it is built

- `src/app/` holds the routes, `src/screens/` the screens and `src/components/` the shared parts. Colours for the Everyday, Dark and High contrast themes are in `src/lib/theme.ts`.
- `src/engine/` does the PDF work in two hidden web views ([Expo DOM components](https://docs.expo.dev/guides/dom-components/)), because PDF.js needs a canvas. One opens, draws and edits files. The other reads scans, so pages keep moving meanwhile. `channel.ts` hands them jobs and starts again if the phone closes one.
- Files stay in the app's own folder (`src/lib/library.ts`). The first version of each PDF is kept so changes can be undone later.
- Marks are saved as standard PDF annotations with the same private record as the website, so either one can open and change them.

### Reading text in scans

Tesseract runs on the phone with the English and Hindi data inside the app, so it works offline and nothing is uploaded. The words are added to the PDF as invisible text that other PDF apps can search and copy.

### Saving

**Save or share** offers Google Drive (through Google's own service), a folder on the phone, which includes iCloud Drive, and the phone's share list. JioCloud has no public service for other apps, so files reach it through the share list, when its app is installed.

## Accounts and Google Drive

Sign in uses the same Supabase project as the website (`../backend/README.md`). Until these steps are done, the sign in screen says that accounts are not connected, and the rest of the app works.

1. Set up Supabase as described there, and run **Deploy cloud backend** again. It adds the `account` function that deletes an account.
2. Supabase → **Authentication → URL Configuration → Redirect URLs**: add `pdfstudiopro://**`, and `exp://**` while testing in Expo Go. Remove the second one before the app is released.
3. **Google**
   1. In Google Cloud, create a project, turn on the **Google Drive API**, and fill in the consent screen with the scope `.../auth/drive.file`.
   2. Create an OAuth client of type **Web application** with the redirect URL `https://<project ref>.supabase.co/auth/v1/callback`.
   3. Put its id and secret in Supabase → **Authentication → Sign In / Providers → Google**.
4. **Apple** (needs the paid Apple Developer Program)
   1. Register the app id `com.simpleappslab.pdfstudiopro.app` with **Sign in with Apple**.
   2. In Supabase → **Providers → Apple**, add `com.simpleappslab.pdfstudiopro.app` to the client ids, and `host.exp.Exponent` while testing in Expo Go. Remove the second one before release.
   3. Android also needs a Services ID and a key from Apple in the same place.
5. Copy `.env.example` to `.env.local`, fill in the project URL and the **publishable** key, and start the app again.

## Check changes

```sh
npm run typecheck
npm test
npm install --no-save playwright@1.63.0 && npx playwright install chromium
export EXPO_PUBLIC_SUPABASE_URL=https://accounts.test EXPO_PUBLIC_SUPABASE_KEY=public
npm run export:web && npm run export:ios && npm run e2e
```

The browser tests use the exported app at phone size, and run the iPhone web views behind a stand-in for the phone. Sign in and Drive are tested against stand-in servers. The camera, Face ID, the share list and Apple's own sign in window can only be tried on a phone.
