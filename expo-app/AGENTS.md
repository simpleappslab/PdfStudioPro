# Pagebrisk PDF phone app

An Expo SDK 58 app. Read `README.md` first. The website in `../ui` is a separate product and stays as it is.

- Expo changes every release. Check https://docs.expo.dev/versions/v58.0.0/ before using an API.
- The app must keep running in Expo Go, so add only modules that Expo Go includes. `modules/recents` is the one exception, and the app runs without it. Never commit `ios/` or `android/`.
- PDF work runs in `src/engine`, inside web views. Code there cannot use React Native, and code outside cannot use a canvas.
- Share PDF logic with the website through `@core/*`. Do not copy it, and do not change it only for this app.
- Take every colour, shadow and text size from `src/lib/theme.ts` and `src/components/text.tsx`, and check all three themes.
- One main action per screen, touch targets of at least 44 points, spacing in steps of 8, and a next step in every empty and error state.
- Run `npm run typecheck`, `npm test` and the browser tests before finishing.
