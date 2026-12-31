# PDF Studio Pro (Expo)

The phone app, built with Expo SDK 58 and Expo Router. Everything happens on the device; nothing is uploaded.

## What it does

- Open a PDF, merge PDFs, turn photos or one camera picture into a PDF
- Read, highlight, draw, add text and sign, then save and share
- Go to a page, undo, and recent files with the last page read

**Controls hide while reading.** They go away after 3 seconds or on scrolling down, and a tap brings them back.
They stay while a tool, a sheet or a selected item is in use, and always when a screen reader is on.
With Highlight or Draw on, one finger marks and two fingers scroll.

## Not here yet

Changing text already in the PDF, zoom, page rotate and delete, automatic page edges when scanning, compress,
convert, forms, digital IDs, password-protected files, dark theme. Added text supports Latin letters only.

## Where things are

- `src/app/` screens, `src/components/` shared parts, `src/theme/tokens.ts` colours, spacing and glass
- `src/dom/PdfView.tsx` draws pages with pdf.js in an Expo DOM component
- `src/lib/pdf.ts` writes marks into the PDF with pdf-lib; `src/lib/storage.ts` keeps files on the phone
- Design: Subframe project "PDF Studio Pro", glass version. Android gets solid panels instead of live blur.

## Run

    npm ci
    npx expo start

## Checks

    npx tsc --noEmit
    npx expo export --platform android --output-dir /tmp/exp-android
