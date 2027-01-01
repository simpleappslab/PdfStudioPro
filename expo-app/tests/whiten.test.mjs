import assert from 'node:assert/strict';
import test from 'node:test';

import {whiten} from '../src/engine/whiten.mjs';

/** A 100 by 100 picture of `paper`, with the first `inked` pixels in `ink`. */
const page = (paper, ink, inked) => ({data: Uint8ClampedArray.from({length: 40000}, (_, i) => [...(i / 4 < inked ? ink : paper), 255][i % 4])});
const pixel = ({data}, n) => [...data.slice(n * 4, n * 4 + 3)];

test('cream paper turns white and ink stays dark, however little is written', () => {
  for (const inked of [0, 50, 2000]) {
    const image = page([244, 241, 234], [34, 34, 34], inked);
    whiten(image);
    assert.deepEqual(pixel(image, 9999), [255, 255, 255]);
    if (inked) assert.ok(Math.max(...pixel(image, 0)) < 40);
  }
});

test('paper in warm light turns white', () => {
  const image = page([220, 200, 170], [50, 40, 30], 500);
  whiten(image);
  assert.deepEqual(pixel(image, 9999), [255, 255, 255]);
});

test('a coloured page keeps its colour', () => {
  const image = page([40, 90, 200], [10, 10, 10], 500);
  whiten(image);
  const [red, , blue] = pixel(image, 9999);
  assert.ok(blue - red > 100);
});
