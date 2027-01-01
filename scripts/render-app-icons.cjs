// Draws every site and phone app icon, and the start screens, from ui/assets/pdf-studio-mark.svg.
// Run it only when the logo changes:
//   node scripts/render-app-icons.cjs   (needs Playwright and Python with Pillow)
const { chromium } = require('playwright');
const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const svg = readFileSync(path.join(root, 'ui/assets/pdf-studio-mark.svg'), 'utf8');
const defs = svg.match(/<defs>[\s\S]*<\/defs>/)[0];
const tile = svg.match(/<rect id="tile"[^>]*fill="([^"]+)"/)[1];
const mark = svg.match(/<g id="mark"[\s\S]*<\/g>/)[0];
// The start screens sit on one flat colour, which the phone draws around the picture.
const flat = require('../mobile/capacitor.config.json').plugins.SplashScreen.backgroundColor;
const draw = (scale, back = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${defs}${back}<g transform="translate(32 32) scale(${scale}) translate(-32 -32)">${mark}</g></svg>`;
const square = `<rect width="64" height="64" fill="${tile}"/>`;
// Apple and Android cut their own corners, so those icons fill the square.
const full = draw(1, square);
const maskable = draw(.84, square);
const round = draw(.86, `<circle cx="32" cy="32" r="32" fill="${tile}"/>`);
const front = draw(.74);
const start = draw(.16, `<rect width="64" height="64" fill="${flat}"/>`);

const jobs = [
  ['ui/assets/icon-180.png', full, 180, true],
  ['ui/assets/icon-192.png', svg, 192],
  ['ui/assets/icon-512.png', svg, 512],
  ['ui/assets/icon-maskable-512.png', maskable, 512, true],
  ['mobile/resources/ios/AppIcon.appiconset/AppIcon-512@2x.png', full, 1024, true],
  ...['', '-1', '-2'].map(suffix => [`mobile/resources/ios/Splash.imageset/splash-2732x2732${suffix}.png`, start, 2732, true]),
  ['mobile/resources/android/drawable/splash.png', front, 1152],
  ['expo-app/assets/icon.png', full, 1024, true],
  ['expo-app/assets/icon-front.png', front, 1024],
  ['expo-app/assets/splash.png', draw(1.2), 512],
  ['expo-app/assets/favicon.png', svg, 48],
  ...[['mdpi', 1], ['hdpi', 1.5], ['xhdpi', 2], ['xxhdpi', 3], ['xxxhdpi', 4]].flatMap(([density, scale]) => [
    [`mobile/resources/android/mipmap-${density}/ic_launcher.png`, svg, 48 * scale],
    [`mobile/resources/android/mipmap-${density}/ic_launcher_round.png`, round, 48 * scale],
    [`mobile/resources/android/mipmap-${density}/ic_launcher_foreground.png`, front, 108 * scale],
  ]),
];
(async () => {
  const browser = await chromium.launch();
  for (const [name, image, size, solid] of jobs) {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    await page.setContent(`<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${image}`);
    await page.screenshot({ path: path.join(root, name), omitBackground: !solid });
    await page.close();
  }
  await browser.close();
  // The App Store rejects icons with a transparency layer, so the solid ones lose theirs.
  execFileSync('python3', ['-c', `
import sys
from PIL import Image
for entry in sys.argv[1:]:
    solid, name = entry.split(':', 1)
    image = Image.open(name)
    image.convert('RGB' if solid == '1' else 'RGBA').save(name, optimize=True)
`, ...jobs.map(([name, , , solid]) => (solid ? '1:' : '0:') + path.join(root, name))], { stdio: 'inherit' });
})();
