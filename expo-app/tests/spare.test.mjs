import assert from 'node:assert/strict';
import test from 'node:test';

import {spare} from '../src/lib/spare.ts';

const docs = [{id: 'new', rev: 2, at: 30}, {id: 'old', rev: 0, at: 10}];
const names = files => files.map(file => file.name);

test('pictures of deleted PDFs and changed pages are let go', () => {
  const files = [{doc: 'gone', name: '0-base-0.jpg', size: 1}, {doc: 'new', name: '1-base-0.jpg', size: 1}, {doc: 'new', name: '2-base-0.jpg', size: 1}, {doc: 'old', name: '0-base-0.jpg', size: 1}];
  assert.deepEqual(names(spare(files, docs)), ['0-base-0.jpg', '1-base-0.jpg']);
});

test('when room runs out, the PDF opened longest ago goes first and the newest always stays', () => {
  const files = [{doc: 'new', name: '2-a.jpg', size: 90}, {doc: 'old', name: '0-b.jpg', size: 20}];
  assert.deepEqual(names(spare(files, docs, 100)), ['0-b.jpg']);
  assert.deepEqual(names(spare(files, docs, 50)), ['0-b.jpg']);
  assert.deepEqual(names(spare(files, docs, 110)), []);
});
