import test from 'node:test';
import assert from 'node:assert/strict';
import {legalLinks, legalPages, render} from '../scripts/legal-pages.mjs';

const details = {name: 'A & B', address: '1 Street', effective: '1 January 2030', email: 'help@example.com'};

test('the pages are left out without a support address or a date', async () => {
  for (const key of ['effective', 'email']) assert.deepEqual(await legalPages({...details, [key]: ' '}, {PRO_LIMIT: ''}), [], key);
  assert.equal(legalLinks([]), '');
});

test('both pages name the owner, leave no gaps and have a contact part', async () => {
  const pages = await legalPages(details, {PRO_LIMIT: ''});
  assert.deepEqual(pages.map(page => page.file), ['privacy.html', 'terms.html']);
  for (const {html} of pages) {
    assert.doesNotMatch(html, /\{\{|\*\*|\]\(/);
    assert.match(html, /A &amp; B/);
    assert.match(html, /<h2 id="contact">Contact<\/h2>\n<p>A &amp; B<br>1 Street<br><a href="mailto:help@example.com">/);
  }
  assert.match(pages[0].html, /<title>Privacy policy/);
});

test('without a name or address the pages still read well', async () => {
  for (const {html} of await legalPages({...details, name: '', address: ''}, {PRO_LIMIT: ''})) {
    assert.match(html, /the developer of PDF Studio Pro/);
    assert.match(html, /Contact<\/h2>\n<p>PDF Studio Pro<br><a href="mailto:/);
  }
});

test('headings, lists, bold words and links', () => {
  assert.deepEqual(render('# Top\n\n## One, two\n\n- **a** < b\n- [c](d.html)'),
    {title: 'Top', body: '<h2 id="one-two">One, two</h2>\n<ul>\n<li><strong>a</strong> &lt; b</li>\n<li><a href="d.html">c</a></li>\n</ul>'});
});
