// Draws the phone apps' icons and start screens from the logo. Run it only when the logo changes:
//   node scripts/render-app-icons.cjs <pdf-site>/assets/pdf-studio-mark.svg   (needs Playwright)
// Then drop the transparency layer from the App Store icon, which Apple rejects.
const { chromium } = require('playwright');
const { readFileSync, mkdirSync } = require('node:fs');
const path = require('node:path');

const svg = readFileSync(process.argv[2], 'utf8');
const open = svg.slice(0, svg.indexOf('<rect'));
const art = svg.slice(svg.indexOf('/>', svg.indexOf('<rect')) + 2);
const out = path.join(__dirname, '../mobile/resources');
const at = (scale, body = art) => `<g transform="translate(32 32) scale(${scale}) translate(-32 -32.500)">${body}</g></svg>`;
const full = open + '<rect width="64" height="64" fill="url(#mark-bg)"/>' + at(1.12);
const round = open + '<circle cx="32" cy="32" r="32" fill="url(#mark-bg)"/>' + at(.9);
const front = open + at(.74);
const start = open + '<rect width="64" height="64" fill="#4F3CD0"/>' + at(.16);

const jobs = [
  ['ios/AppIcon.appiconset/AppIcon-512@2x.png', full, 1024, true],
  ...['', '-1', '-2'].map(suffix => [`ios/Splash.imageset/splash-2732x2732${suffix}.png`, start, 2732, true]),
  ['android/drawable/splash.png', open + at(.74), 1152],
  ...[['mdpi', 1], ['hdpi', 1.5], ['xhdpi', 2], ['xxhdpi', 3], ['xxxhdpi', 4]].flatMap(([density, scale]) => [
    [`android/mipmap-${density}/ic_launcher.png`, svg, 48 * scale],
    [`android/mipmap-${density}/ic_launcher_round.png`, round, 48 * scale],
    [`android/mipmap-${density}/ic_launcher_foreground.png`, front, 108 * scale],
  ]),
];
(async () => {
  const browser = await chromium.launch();
  for (const [name, image, size, solid] of jobs) {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    await page.setContent(`<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${image}`);
    mkdirSync(path.dirname(path.join(out, name)), { recursive: true });
    await page.screenshot({ path: path.join(out, name), omitBackground: !solid });
    await page.close();
  }
  await browser.close();
})();
