import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileName, freeName, incomingName} from '../mobile/names.mjs';

test('file names keep their language and lose what file systems reject', () => {
  assert.equal(fileName('चालान 7.pdf'), 'चालान 7.pdf');
  assert.equal(fileName('a/b:c?.pdf'), 'a_b_c_.pdf');
  assert.equal(fileName('../../x.pdf'), '_.._x.pdf');
  assert.equal(fileName(''), 'export.pdf');
  assert.ok(fileName('x'.repeat(400) + '.pdf').endsWith('.pdf'));
});

test('a new document never takes the name of a saved one', () => {
  assert.equal(freeName('a.pdf', new Set()), 'a.pdf');
  assert.equal(freeName('A.pdf', new Set(['a.pdf', 'a (2).pdf'])), 'A (3).pdf');
  assert.equal(freeName('a.pdf', new Set(['a.pdf']), '123'), 'a 123.pdf');
});

test('only files the native side copied are accepted', () => {
  const id = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
  assert.equal(incomingName('file:///data/cache/incoming/' + id + '/My%20file.pdf'), 'My file.pdf');
  for (const url of ['file:///data/databases/app.db', 'https://example.com/incoming/' + id + '/a.pdf', 'content://x/incoming/' + id + '/a.pdf',
    'file:///data/incoming/' + id + '/../../secret', 'file:///data/incoming/' + id + '/%2e%2e', '', null]) assert.equal(incomingName(url), '', String(url));
});
