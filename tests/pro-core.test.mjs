import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync, sign, createPublicKey} from 'node:crypto';
import {unzipSync, zipSync, strToU8, strFromU8} from 'fflate';
import {
  fillTemplate, batesLabel, toPagePoint, displaySize, anchor, cropBox,
  paragraphsFromItems, buildDocx, rowsFromItems, toCsv, verifyLicense, consumeTrial, trialLeft,
} from '../ui/pro-core.mjs';

const item = (str, x, y, size = 12, width = str.length * size * .5) => ({str, transform: [size, 0, 0, size, x, y], width, height: size});

test('templates and Bates labels', () => {
  assert.equal(fillTemplate('Page {page} of {total} {bates}', {page: 2, total: 9, bates: 'X-01'}), 'Page 2 of 9 X-01');
  assert.equal(fillTemplate('{unknown} {file}', {file: 'a'}), '{unknown} a');
  assert.equal(batesLabel('ACME-', 42, 6), 'ACME-000042');
  assert.throws(() => batesLabel('A', -1));
});

test('visual points map into rotated page space', () => {
  const box = {x: 0, y: 0, width: 600, height: 800};
  assert.deepEqual(toPagePoint(0, box, 10, 20), {x: 10, y: 20});
  // Rotated 90° clockwise the reader sees 800 wide by 600 tall.
  assert.deepEqual(displaySize(90, box), {width: 800, height: 600});
  assert.deepEqual(toPagePoint(90, box, 0, 0), {x: 600, y: 0});
  assert.deepEqual(toPagePoint(90, box, 800, 600), {x: 0, y: 800});
  assert.deepEqual(toPagePoint(180, box, 0, 0), {x: 600, y: 800});
  assert.deepEqual(toPagePoint(270, box, 0, 0), {x: 0, y: 800});
  assert.deepEqual(toPagePoint(-90, {...box, x: 5, y: 7}, 1, 2), {x: 7, y: 806});
});

test('anchor and crop helpers', () => {
  assert.deepEqual(anchor('bottom-center', {width: 600, height: 800}, 100, 10), {x: 250, y: 28});
  assert.deepEqual(anchor('top-right', {width: 600, height: 800}, 100, 10), {x: 472, y: 762});
  assert.deepEqual(cropBox({x: 0, y: 0, width: 600, height: 800}, 20), {x: 20, y: 20, width: 560, height: 760});
  assert.throws(() => cropBox({x: 0, y: 0, width: 100, height: 100}, 40));
});

test('text items become paragraphs and spreadsheet rows', () => {
  const items = [
    item('Invoice', 50, 750, 20),
    item('Thanks for your', 50, 700),
    item('business and', 50, 686),
    item('support.', 50, 672),
    item('Item', 50, 600), item('Qty', 300, 600), item('Price', 450, 600),
    item('Design', 50, 586), item('2', 300, 586), item('1,200.00', 450, 586),
  ];
  const paragraphs = paragraphsFromItems(items);
  assert.deepEqual(paragraphs[0], {text: 'Invoice', size: 20});
  assert.equal(paragraphs[1].text, 'Thanks for your business and support.');
  const rows = rowsFromItems(items);
  assert.deepEqual(rows.at(-1), ['Design', '2', '1,200.00']);
  assert.deepEqual(rows.at(-2), ['Item', 'Qty', 'Price']);
});

test('CSV escapes quotes and neutralises formulas but keeps numbers', () => {
  assert.equal(toCsv([['a,b', 'say "hi"', '=SUM(A1)', '-5', '+12.5%']]),
    '\ufeff"a,b","say ""hi""","\'=SUM(A1)",-5,+12.5%\r\n');
});

test('docx package holds escaped text and a page break', () => {
  const bytes = buildDocx([[{text: 'A & <B>', size: 18}], [{text: 'Two', size: 11}]], {zipSync, strToU8}, 'T');
  const files = unzipSync(bytes);
  assert.ok(files['[Content_Types].xml']);
  const xml = strFromU8(files['word/document.xml']);
  assert.match(xml, /A &amp; &lt;B&gt;/);
  assert.match(xml, /<w:b\/><w:sz w:val="36"\/>/);
  assert.match(xml, /w:type="page"/);
});

test('licence keys verify, reject tampering and expire', async () => {
  const {privateKey} = generateKeyPairSync('ed25519');
  const publicKey = createPublicKey(privateKey).export({format: 'jwk'}).x;
  const issue = payload => {
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    return 'PSP1.' + body + '.' + sign(null, Buffer.from(body), privateKey).toString('base64url');
  };
  const key = issue({plan: 'pro', sub: 'order-1', exp: '2030-01-01T00:00:00Z'});
  assert.equal((await verifyLicense(key, publicKey, new Date('2027-01-01'))).plan, 'pro');
  await assert.rejects(verifyLicense(key, publicKey, new Date('2031-01-01')), /expired/);
  const forged = 'PSP1.' + Buffer.from(JSON.stringify({plan: 'lifetime'})).toString('base64url') + '.' + key.split('.')[2];
  await assert.rejects(verifyLicense(forged, publicKey), /not valid/);
  await assert.rejects(verifyLicense('nope', publicKey), /does not look like/);
  await assert.rejects(verifyLicense(key, ''), /not configured/);
  await assert.rejects(verifyLicense(issue({plan: 'gold'}), publicKey), /unknown plan/);
});

test('daily trial resets each day', () => {
  let state = consumeTrial(null, '2026-12-18', 2);
  assert.deepEqual([state.allowed, state.remaining], [true, 1]);
  state = consumeTrial(state.usage, '2026-12-18', 2);
  assert.deepEqual([state.allowed, state.remaining], [true, 0]);
  assert.equal(consumeTrial(state.usage, '2026-12-18', 2).allowed, false);
  assert.equal(consumeTrial(state.usage, '2026-12-19', 2).allowed, true);
});

test('checking the free tries left does not spend one', () => {
  assert.equal(trialLeft(null, '2026-12-23'), 3);
  assert.equal(trialLeft({day: '2026-12-23', count: 2}, '2026-12-23'), 1);
  assert.equal(trialLeft({day: '2026-12-23', count: 3}, '2026-12-23'), 0);
  assert.equal(trialLeft({day: '2026-12-22', count: 3}, '2026-12-23'), 3);
});
