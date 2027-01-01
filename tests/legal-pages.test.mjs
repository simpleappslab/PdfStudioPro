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
    assert.match(html, /the developer of Pagebrisk PDF/);
    assert.match(html, /Contact<\/h2>\n<p>Pagebrisk PDF<br><a href="mailto:/);
  }
});

test('the terms name a law only with both a country and courts', async () => {
  const law = async more => (await legalPages({...details, ...more}, {PRO_LIMIT: ''}))[1].html.includes('The law of India applies to these terms, and the courts of Bengaluru decide');
  assert.equal(await law({country: 'India', courts: 'Bengaluru'}), true);
  assert.equal(await law({country: 'India'}), false);
});

test('the account parts and the deletion page appear only when people can make an account', async () => {
  const without = await legalPages(details, {PRO_LIMIT: ''}), on = await legalPages(details, {PRO_LIMIT: ''}, {accounts: true});
  assert.match(without[0].html, /There is no account to make/);
  for (const {html} of without) assert.doesNotMatch(html, /Supabase|delete-account|\{\{/);
  assert.deepEqual(on.map(page => page.file), ['privacy.html', 'terms.html', 'delete-account.html']);
  assert.match(on[0].html, /Supabase/);
  assert.doesNotMatch(on[0].html, /There is no account to make/);
  for (const {html} of on.slice(0, 2)) assert.match(html, /href="delete-account\.html"/);
  assert.match(on[2].html, /id="in-the-phone-app"/);
  for (const {html} of on) assert.doesNotMatch(html, /\{\{|\*\*|\]\(|>undefined</);
});

test('headings, lists, bold words and links', () => {
  assert.deepEqual(render('# Top\n\n## One, two\n\n- **a** < b\n- [c](d.html)'),
    {title: 'Top', body: '<h2 id="one-two">One, two</h2>\n<ul>\n<li><strong>a</strong> &lt; b</li>\n<li><a href="d.html">c</a></li>\n</ul>'});
});
