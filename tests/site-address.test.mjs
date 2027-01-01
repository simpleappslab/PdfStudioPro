import test from 'node:test';
import assert from 'node:assert/strict';
import {HOME, siteAddress} from '../scripts/task-pages.mjs';

test('the site address ends in a slash and is always https', () => {
  assert.equal(siteAddress('http://pdf.example.com'), 'https://pdf.example.com/');
  assert.equal(siteAddress('https://pdf.example.com/'), 'https://pdf.example.com/');
  assert.equal(siteAddress('https://name.github.io/Repo'), 'https://name.github.io/Repo/');
  for (const nothing of [undefined, '', ' ']) assert.equal(siteAddress(nothing), HOME);
});
