# Pagebrisk PDF phone app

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
- Files stay in the app's own folder (`src/lib/library.ts`). Up to 20 versions of each PDF are kept (`src/lib/history.ts`), and **More → Changes** goes back to any of them.
- PDFs from other apps arrive through `src/lib/incoming.ts`.
- Page pictures are kept to save drawing them again, up to about 150 MB. `src/lib/cache.ts` clears old ones at start, and gives memory back when the app leaves the screen.
- Marks are saved as standard PDF annotations with the same private record as the website, so either one can open and change them.

### Reading text in scans

Tesseract runs on the phone with the English and Hindi data inside the app, so it works offline and nothing is uploaded. The words are added to the PDF as invisible text that other PDF apps can search and copy.

### Passwords

[QPDF](https://github.com/ttomohisa/wasm-zoo) runs in the same web view as the other PDF work, so passwords never leave the phone and are not stored. A PDF that needs a password asks for it when it is added, and the app keeps an open copy. If the password allows reading only, the PDF cannot be changed here, and sharing it sends the file as it came, still locked. **Lock with a password** makes an AES-256 copy to save or send.

`metro.config.js` points at the core file inside that package, which it does not list, so its version is fixed. Run the tests after changing it.

### App lock

**Settings → Signing and lock → Lock the app** asks for Face ID, a fingerprint or the phone's passcode at start and each time the app comes back (`src/components/lock.tsx`). It also hides the pages in the list of open apps: with `expo-screen-capture` on iPhone, and on Android with the small module in `modules/recents`, because the package's Android half watches for screenshots. Android 12 and older can only do this by blocking screenshots while the lock is on. It covers the screen and does not encrypt the files: the phone's own storage encryption does that. Expo Go cannot use Face ID, so it asks for the passcode there.

### Blacking out text

The copy is made only from pictures of the pages, with the boxes painted over before each picture is taken. Nothing is copied from the old file, so no words, attachments or earlier versions stay in it.

### Saving

**Save or share** offers Google Drive (through Google's own service), a folder on the phone, which includes iCloud Drive, and the phone's share list. JioCloud has no public service for other apps, so files reach it through the share list, when its app is installed.

## Accounts and Google Drive

Sign in uses the same Supabase project as the website (`../backend/README.md`). Until these steps are done, the app hides sign in and Google Drive, and the rest works. The sign in page shows only the ways that are turned on in Supabase, so Google can start alone. Google Drive needs an account first, because connecting it goes through Supabase and leaves a sign in there that the person must be able to delete.

1. Create a Supabase project, and run `backend/supabase/migrations/20270101000000_delete_account.sql` in its SQL editor. It adds the `delete_account` function, which lets people delete their own account.
2. Supabase → **Authentication → URL Configuration → Redirect URLs**: add `pagebrisk://**`, and `exp://**` while testing in Expo Go. Remove the second one before the app is released.
3. **Google**
   1. In Google Cloud, create a project, turn on the **Google Drive API**, and fill in the consent screen with the scope `.../auth/drive.file`.
   2. Create an OAuth client of type **Web application** with the redirect URL `https://<project ref>.supabase.co/auth/v1/callback`.
   3. Put its id and secret in Supabase → **Authentication → Sign In / Providers → Google**.
4. **Apple** (needs the paid Apple Developer Program)
   1. Register the app id `com.simpleappslab.pagebrisk` with **Sign in with Apple**.
   2. In Supabase → **Providers → Apple**, add `com.simpleappslab.pagebrisk` to the client ids, and `host.exp.Exponent` while testing in Expo Go. Remove the second one before release.
   3. Android also needs a Services ID and a key from Apple in the same place.
5. Copy `.env.example` to `.env.local`, fill in the project URL and the **publishable** key, and start the app again.

## Release it

See [STORES.md](STORES.md).

## Check changes

```sh
npm run typecheck
npm test
npm install --no-save playwright@1.63.0 && npx playwright install chromium
export EXPO_PUBLIC_SUPABASE_URL=https://accounts.test EXPO_PUBLIC_SUPABASE_KEY=public
npm run export:web && npm run export:ios && npm run e2e
```

The browser tests use the exported app at phone size, and run the iPhone web views behind a stand-in for the phone. Sign in and Drive are tested against stand-in servers. The camera, the share list and Apple's own sign in window can only be tried on a phone. GitHub also builds the real apps, opens a PDF in them, and tries the app lock with an emulator's PIN and a simulator's Face ID (`tests/native/`).
