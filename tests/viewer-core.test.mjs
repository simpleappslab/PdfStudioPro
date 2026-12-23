import test from 'node:test';
import assert from 'node:assert/strict';
import {POINT, zoomScale, nextZoom, renderScale, currentPage, indexText, findMatches, mergeRects} from '../ui/viewer-core.mjs';

const page = {width: 600, height: 800};
test('zoom choices', () => {
  assert.equal(zoomScale('1', page, {width: 1000, height: 700}), POINT);
  assert.equal(zoomScale('fit', page, {width: 900, height: 700}), 1.5);
  assert.equal(zoomScale('page', page, {width: 900, height: 400}), .5);
  assert.ok(nextZoom(1, 1) > 1 && nextZoom(1, -1) < 1);
});
test('large pages are drawn within a pixel budget', () => {
  const scale = renderScale(5, 3, page);
  assert.ok(scale > 0 && page.width * scale * page.height * scale < 40_000_000);
});
test('the current page is the one being read', () => {
  assert.equal(currentPage([0, 1000, 2000], [990, 1990, 2990], 0, 800), 0);
  assert.equal(currentPage([0, 1000, 2000], [990, 1990, 2990], 1100, 800), 1);
});
test('search spans items and ignores case', () => {
  const index = indexText([{str: 'Total ', hasEOL: false}, {str: 'Due', hasEOL: true}, {str: 'total due'}]);
  assert.equal(findMatches(index, 'total due', 10).length, 2);
  assert.equal(findMatches(index, 'missing', 10).length, 0);
});
test('neighbouring boxes on a line merge', () => {
  assert.equal(mergeRects([[0, 0, 10, 10], [11, 0, 10, 10], [0, 30, 10, 10]]).length, 2);
});
