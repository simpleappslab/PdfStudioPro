# Landing page (React + React Bits)

A React version of the landing page, served at `/landing/` beside the app. It uses five
[React Bits](https://reactbits.dev) components, copied into `src/bits/` with their licence:
Aurora, BlurText, GradientText, ShinyText and SpotlightCard.

The site build does not run Node for this folder, so the built page is committed:

    cd landing && npm ci && npm run build   # writes ../ui/landing/

`scripts/package-pdf-site.mjs` copies `ui/landing/` into the site. The offline worker leaves
`/landing/` alone, so it is never swapped for the app.
