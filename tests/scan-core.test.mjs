import test from 'node:test';
import assert from 'node:assert/strict';
import {
  toGray, otsuThreshold, findDocument, quadArea, quadDrift, flatSize, rectToQuad, warp,
  applyFilter, pageSize, scanName, scaleQuad, asksAgain, cameraSteps,
} from '../ui/scan-core.mjs';

function canvas(width, height, paint) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const [r, g, b] = paint(x, y);
    const i = (y * width + x) * 4;
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
  }
  return {width, height, data};
}

// Point-in-convex-quad test for painting a tilted sheet of paper.
function inside(quad, x, y) {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = quad[i], b = quad[(i + 1) % 4];
    const cross = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
    if (cross !== 0) {
      if (sign && Math.sign(cross) !== sign) return false;
      sign = Math.sign(cross);
    }
  }
  return true;
}

test('otsu splits a two-tone image between its tones', () => {
  const gray = Uint8Array.from([...Array(500).fill(40), ...Array(500).fill(220)]);
  const threshold = otsuThreshold(gray);
  assert.ok(threshold >= 40 && threshold < 220, String(threshold));
});

test('finds a tilted sheet of paper on a dark desk', () => {
  const sheet = [{x: 40, y: 20}, {x: 150, y: 30}, {x: 140, y: 110}, {x: 30, y: 100}];
  const image = canvas(180, 130, (x, y) => inside(sheet, x, y) ? [235, 232, 225] : [60, 55, 50]);
  const found = findDocument(toGray(image), image.width, image.height);
  assert.ok(found, 'document found');
  for (let i = 0; i < 4; i++) {
    assert.ok(Math.hypot(found[i].x - sheet[i].x, found[i].y - sheet[i].y) <= 3, `corner ${i}: ${JSON.stringify(found[i])}`);
  }
});

test('ignores frames with no page or a page that fills the frame', () => {
  const blank = canvas(80, 60, () => [70, 70, 70]);
  assert.equal(findDocument(toGray(blank), 80, 60), null);
  const full = canvas(80, 60, () => [240, 240, 240]);
  assert.equal(findDocument(toGray(full), 80, 60), null);
  const speck = canvas(80, 60, (x, y) => x > 38 && x < 42 && y > 28 && y < 32 ? [250, 250, 250] : [50, 50, 50]);
  assert.equal(findDocument(toGray(speck), 80, 60), null);
});

test('quad helpers', () => {
  const square = [{x: 0, y: 0}, {x: 10, y: 0}, {x: 10, y: 10}, {x: 0, y: 10}];
  assert.equal(quadArea(square), 100);
  assert.deepEqual(scaleQuad(square, 2)[2], {x: 20, y: 20});
  assert.equal(quadDrift(square, square, 10), 0);
  assert.equal(quadDrift(square, null, 10), Infinity);
  assert.deepEqual(flatSize(square), {width: 10, height: 10});
  assert.deepEqual(flatSize([{x: 0, y: 0}, {x: 4000, y: 0}, {x: 4000, y: 2000}, {x: 0, y: 2000}]), {width: 2000, height: 1000});
});

test('homography sends rectangle corners to the quad corners', () => {
  const quad = [{x: 10, y: 5}, {x: 90, y: 15}, {x: 80, y: 70}, {x: 5, y: 60}];
  const map = rectToQuad(200, 100, quad);
  const corners = [map(0, 0), map(200, 0), map(200, 100), map(0, 100)];
  corners.forEach((point, i) => {
    assert.ok(Math.abs(point.x - quad[i].x) < 1e-6 && Math.abs(point.y - quad[i].y) < 1e-6);
  });
});

test('warp flattens the region inside the quad', () => {
  // Left half red, right half blue; flatten the whole frame and check the halves survive.
  const image = canvas(40, 20, x => x < 20 ? [255, 0, 0] : [0, 0, 255]);
  const out = warp(image, [{x: 0, y: 0}, {x: 40, y: 0}, {x: 40, y: 20}, {x: 0, y: 20}], {width: 20, height: 10});
  assert.equal(out.width, 20);
  assert.equal(out.data[0], 255);
  const last = (10 * 20 - 1) * 4;
  assert.equal(out.data[last + 2], 255);
});

test('black & white filter removes a shadow but keeps ink', () => {
  const image = canvas(80, 80, (x, y) => {
    const paper = x < 40 ? 230 : 150; // right half is in shadow
    const ink = y > 38 && y < 42 && x % 20 < 10;
    return ink ? [paper * 0.4, paper * 0.4, paper * 0.4] : [paper, paper, paper];
  });
  applyFilter(image, 'bw');
  const at = (x, y) => image.data[(y * 80 + x) * 4];
  assert.equal(at(60, 10), 255, 'shadowed paper turns white');
  assert.equal(at(5, 10), 255);
  assert.equal(at(5, 40), 0, 'ink stays black');
  assert.equal(at(65, 40), 0, 'ink in shadow stays black');
});

test('auto filter stretches contrast and original leaves pixels alone', () => {
  const image = canvas(10, 10, (x) => x < 5 ? [100, 100, 100] : [180, 180, 180]);
  applyFilter(image, 'auto');
  assert.ok(image.data[(9) * 4] > 240);
  assert.ok(image.data[0] < 20);
  const original = canvas(2, 2, () => [12, 34, 56]);
  applyFilter(original, 'original');
  assert.deepEqual([...original.data.slice(0, 3)], [12, 34, 56]);
});

test('page size keeps proportions at A4 width', () => {
  assert.deepEqual(pageSize(1000, 1414).width, 595.28);
  assert.ok(Math.abs(pageSize(1000, 1414).height - 841.72) < 0.1);
  assert.ok(pageSize(1414, 1000).width > pageSize(1414, 1000).height);
});

test('scan names use the local date and time', () => {
  assert.equal(scanName(new Date(2026, 11, 18, 9, 5)), 'Scan 2026-12-18 09.05.pdf');
});

/** A 100 by 100 picture of `paper`, with the first `inked` pixels in `ink`. */
const page = (paper, ink, inked) => ({width: 100, height: 100, data: Uint8ClampedArray.from({length: 40000}, (_, i) => [...(i / 4 < inked ? ink : paper), 255][i % 4])});
const pixel = ({data}, n) => [...data.slice(n * 4, n * 4 + 3)];

test('cream paper turns white and ink stays dark, however little is written', () => {
  for (const inked of [0, 50, 2000]) {
    const image = page([244, 241, 234], [34, 34, 34], inked);
    applyFilter(image, 'auto');
    assert.deepEqual(pixel(image, 9999), [255, 255, 255]);
    if (inked) assert.ok(Math.max(...pixel(image, 0)) < 40);
  }
});

test('paper in warm light turns white', () => {
  const image = page([220, 200, 170], [50, 40, 30], 500);
  applyFilter(image, 'auto');
  assert.deepEqual(pixel(image, 9999), [255, 255, 255]);
});

test('a coloured page keeps its colour', () => {
  const image = page([40, 90, 200], [10, 10, 10], 500);
  applyFilter(image, 'auto');
  const [red, , blue] = pixel(image, 9999);
  assert.ok(blue - red > 100);
});

test('a blocked camera gets steps for the browser or phone in use', () => {
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1';
  const android = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36';
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';
  const steps = options => cameraSteps(options).join(' ');
  assert.match(steps({userAgent: iphone}), /Website Settings/);
  assert.match(steps({userAgent: iphone, installed: true}), /Settings, then Apps, then Safari/);
  assert.match(steps({userAgent: iphone.replace('Version/26.0', 'CriOS/143.0')}), /Choose Chrome/);
  assert.match(steps({userAgent: mac, touch: true}), /Website Settings/, 'an iPad says it is a Mac');
  assert.match(steps({userAgent: mac}), /menu bar/);
  assert.match(steps({userAgent: android}), /Site controls/);
  assert.match(steps({userAgent: android, platform: 'android'}), /Pagebrisk PDF, then Permissions/);
  assert.deepEqual([iphone, mac, android].map(asksAgain), [true, true, false]);
});
