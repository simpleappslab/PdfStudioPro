# Releasing to the App Store and Google Play

The apps are built by GitHub (`.github/workflows/phone-app.yml`), without Expo's paid service. Every change to the app builds both, starts them, and opens a PDF from another app in them. Releasing needs the accounts below, once.

**Before the first release:** the privacy policy must be live at <https://pdf.briskscalar.com/privacy.html>. The name Pagebrisk PDF was not in use on the US App Store or Google Play on 1 January 2027. No trademark register was checked. The ids in `app.json` cannot change after the first release.

## iPhone and iPad

1. Join the [Apple Developer Program](https://developer.apple.com/programs/enroll/) (US$99 a year).
2. In [Certificates, Identifiers & Profiles](https://developer.apple.com/account/resources/identifiers/list), register the app id `com.simpleappslab.pagebrisk` with **Sign in with Apple** ticked.
3. In [App Store Connect](https://appstoreconnect.apple.com/apps), add a new app with that id.
4. In **Users and Access → Integrations → App Store Connect API**, make a key with the **Admin** role. It lets GitHub sign the app without a certificate from a Mac.
5. In the GitHub repository, under **Settings → Secrets and variables → Actions**, add the secret `APP_STORE_KEY` (everything in the downloaded `.p8` file) and the variables `APP_STORE_KEY_ID`, `APP_STORE_ISSUER_ID` and `APPLE_TEAM_ID`.
6. In GitHub, open **Actions → Build phone app → Run workflow**, tick the store box and run it on `main`. The build shows up under **TestFlight** a few minutes later. Try it on a phone before sending it to review.

## Android

1. Open a [Google Play developer account](https://play.google.com/console/signup) (US$25 once).
2. Add the repository secret `ANDROID_SIGNING_KEY`. It is the same one the website's Android download uses (see `../README.md`). Google adds its own signature on top, so this key only proves that an upload is yours.
3. Run the same workflow. Download **Pagebrisk-PDF-for-Google-Play** from the finished run.
4. In the Play Console, create the app and put that file in a **closed test**. A new personal account needs 12 testers who stay in for 14 days before Google allows a public release.

## Listing

Make the pictures again after the screens change, with a build that has the same features as the release:

```sh
npm run export:web && node store/make-pictures.mjs store/pictures
```

| | |
| --- | --- |
| Name (30 letters at most) | Pagebrisk PDF: Sign & Merge |
| Apple subtitle (30) | Annotate, Fill & Scan Docs |
| Google short description (80) | Scan paper, sign, mark up, join and lock PDFs. Your files stay on your phone. |
| Apple keywords (100) | `reader,viewer,form,split,compress,convert,highlight,esign,ocr,redact,combine,lock,draw,stamp,word`. No spaces, singular words, only what the app does, and nothing that is in the name or subtitle already. |
| Category | Productivity (second on Apple: Business) |
| Support address | <https://pdf.briskscalar.com/privacy.html#contact> |
| Privacy policy | <https://pdf.briskscalar.com/privacy.html> |

Description, for both:

> Read, sign and fix PDFs on your phone. Your files stay on it: nothing is uploaded, and you do not need an account.
>
> SCAN
> Point the camera at a page. The app finds its edges, straightens it and makes a clean PDF. It reads English and Hindi in scans, so you can search and copy the words, even offline.
>
> SIGN AND FILL
> Draw your signature once and place it where it belongs. Fill in forms and save a signed copy.
>
> MARK UP
> Highlight, draw and write on any page. Your marks stay editable, and you can go back to an earlier version.
>
> ARRANGE
> Join PDFs, move, turn, add or remove pages, add page numbers, and make large files smaller.
>
> PROTECT
> Lock a PDF with a password, or black out private details for good in a copy.
>
> EASY ON THE EYES
> Everyday, dark and high contrast looks.

## Questions the stores ask

These answers fit a release with sign in and Google Drive, and without online storage or payments. They follow the [privacy policy](https://pdf.briskscalar.com/privacy.html).

| Question | Answer |
| --- | --- |
| Data collected | Email address, name and user ID. Only from people who sign in, linked to them, used for app functionality and account management. Never for ads or tracking. |
| Data shared with others | None. PDFs saved to Google Drive go from the phone to the person's own Drive. |
| Is data encrypted on its way? | Yes |
| Google Play: link to delete an account | <https://pdf.briskscalar.com/delete-account.html>. The app itself has it under Settings, on the account page. |
| Tracking or ads | No |
| Age rating | No to every kind of content, which gives the lowest age |
| Target age on Google Play | 18 and over, so the rules for children's apps do not apply |
| Does all of the app work without signing in? | Yes |
| Apple: does the app use encryption? | Yes, standard algorithms that are not part of Apple's system: AES-256, for locking PDFs. If the app is offered in France, Apple then asks for a French declaration. Leaving France out at first avoids it. |
| Apple: licence agreement | Apple's standard one |
| Apple: note for the reviewer | No account is needed. Tap "Try with a sample" on the first screen. |

## Sign in and Google Drive

Builds show both when the repository **variables** `PDFSTUDIO_SUPABASE_URL` and `PDFSTUDIO_SUPABASE_KEY` are set, and hide both otherwise. "Accounts and Google Drive" in `README.md` has the setup. Turn on Sign in with Apple before the iPhone app goes to the App Store with Google: Apple asks for it, or a similar private choice, next to other companies' sign in.
