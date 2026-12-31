# PDF Studio Pro (Expo)

React Native app built with Expo SDK 58 and Expo Router. Routes live in `src/app/`.

## Scope of this MVP

- Home screen: choose a PDF, read its page count and size on the device. Nothing is uploaded.
- States: empty, loading, error, success. Cancelling the picker keeps the current state.
- Shared tokens in `src/theme/tokens.ts` mirror the web app's palette (`ui/workspace.css`).

Not yet in this MVP: viewing, editing, merge, compress, signing, the Pro tools, scanning.

## Run

    npm install
    npx expo start

## Checks

    npx tsc --noEmit
    npx expo export --platform android --output-dir /tmp/exp-android
