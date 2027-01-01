import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';

const root = new URL('../home-site/', import.meta.url);
const html = readFileSync(new URL('index.html', root), 'utf8'), css = readFileSync(new URL('site.css', root), 'utf8');

test('every file the briskscalar.com page names is there', () => {
  const files = [...html.matchAll(/(?:src|href)="((?:assets\/|site)[^"]+)"/g), ...css.matchAll(/url\(([^)]+)\)/g), ...html.matchAll(/https:\/\/briskscalar\.com\/(assets\/[^"]+)/g)].map(([, file]) => file);
  assert.ok(files.length > 10);
  for (const file of files) assert.ok(existsSync(new URL(file, root)), file);
});

test('each app opens the same address from its tile, its description and the structured data', () => {
  const tiles = [...html.matchAll(/<li class="app[^>]*>\s*<a href="([^"]+)"/g)].map(([, url]) => url);
  const rows = [...html.matchAll(/<a href="([^"]+)">Open /g)].map(([, url]) => url);
  const data = JSON.parse(html.match(/ld\+json">(.*?)<\/script>/s)[1])['@graph'].find(item => item['@type'] === 'ItemList');
  assert.ok(tiles.length);
  assert.deepEqual(rows, tiles);
  assert.deepEqual(data.itemListElement.map(({url}) => url), tiles);
});

test('the page does not link to the source code', () => {
  assert.doesNotMatch(html, /github\.com/);
});
