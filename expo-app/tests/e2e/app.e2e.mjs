// Uses the exported app at phone size. Build it with EXPO_PUBLIC_SUPABASE_URL=https://accounts.test first.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {after, afterEach, before, beforeEach, test} from 'node:test';

import {encrypt} from '@wasm-zoo/qpdf';

import {app, launch, receiptPhoto, serve} from './helpers.mjs';

const open = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': 'location'};
let browser, site, photo, context, page, errors;
const button = name => page.getByRole('button', {name}).last();

before(async () => {
  browser = await launch();
  site = await serve(path.join(app, 'dist/web'));
  photo = await receiptPhoto(browser);
});
after(async () => { await browser.close(); site.close(); });
beforeEach(async () => {
  context = await browser.newContext({viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true});
  page = await context.newPage();
  page.setDefaultTimeout(15000);
  errors = [];
  page.on('pageerror', error => errors.push(error.stack));
  await page.goto(site.url);
});
afterEach(async () => { await context.close(); assert.deepEqual(errors, []); });

async function openSample() {
  await page.getByText('Try with a sample').click();
  await page.getByTestId('page-1').waitFor();
}
async function drawOn(id) {
  const box = await page.getByTestId(id).last().boundingBox();
  await page.mouse.move(box.x + 60, box.y + 110);
  await page.mouse.down();
  for (let i = 0; i < 30; i++) await page.mouse.move(box.x + 60 + i * 5, box.y + 110 + Math.sin(i / 2) * 30);
  await page.mouse.up();
}

/** How many dark dots the page's picture has where `drawOn` draws. Marks that can still be changed are not in it. */
const inkInPicture = () => page.getByTestId('page-1').last().locator('img').first().evaluate(async image => {
  await image.decode();
  const scale = image.naturalWidth / image.getBoundingClientRect().width;
  const canvas = Object.assign(document.createElement('canvas'), {width: 150, height: 64});
  const context = canvas.getContext('2d');
  context.drawImage(image, 60 * scale, 78 * scale, 150 * scale, 64 * scale, 0, 0, 150, 64);
  const {data} = context.getImageData(0, 0, 150, 64);
  let count = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i] + data[i + 1] + data[i + 2] < 480) count++;
  return count;
});

test('marks up and signs a PDF', async () => {
  await openSample();
  await button(/^Draw$/).click();
  await drawOn('page-1');
  await page.getByRole('button', {name: 'Undo', disabled: false}).last().waitFor();
  const before = await inkInPicture();
  await button(/^Sign$/).click();
  await button(/^Draw your signature$/).waitFor();
  // The drawing stays in sight while signing.
  let now = before;
  for (let i = 0; i < 20 && now < before + 100; i++) { await page.waitForTimeout(250); now = await inkInPicture().catch(() => before); }
  assert.ok(now >= before + 100, `The drawing is missing: ${before}, then ${now}`);
  await button(/^Draw your signature$/).click();
  await page.waitForTimeout(400);
  await drawOn('signature-pad');
  await button(/^Use this signature$/).click();
  const box = await page.getByTestId('page-1').last().boundingBox();
  await page.waitForTimeout(400);
  await page.touchscreen.tap(box.x + 200, box.y + 330);
  await button(/^Save signed copy$/).click();
  await page.getByText('Save Sample invoice, signed.pdf').waitFor();
});

test('asks for the camera again after a refusal', async () => {
  const fresh = await browser.newContext({viewport: {width: 390, height: 844}});
  const tab = await fresh.newPage();
  await tab.addInitScript(() => {
    window.asks = 0;
    navigator.permissions.query = async () => ({state: 'prompt'});
    navigator.mediaDevices.getUserMedia = async () => { window.asks++; throw new DOMException('Permission denied', 'NotAllowedError'); };
  });
  await tab.goto(site.url);
  for (const asks of [1, 2]) {
    await tab.getByRole('button', {name: /^Scan$/}).or(tab.getByRole('link', {name: /^Scan$/})).or(tab.getByRole('tab', {name: /^Scan$/})).first().click();
    await tab.waitForFunction(asks => window.asks === asks, asks);
    await tab.getByText('Scan paper with the camera').waitFor();
    assert.equal(await tab.evaluate(() => window.asks), asks, 'it asks once for each visit');
    await tab.getByRole('button', {name: 'Close scanner'}).click();
  }
  await fresh.close();
});

test('scans a photo, reads it and finds it by its words', {timeout: 120000}, async () => {
  await page.goto(site.url + '/scan');
  const chooser = page.waitForEvent('filechooser');
  await button(/^Use (a photo|photos) instead$/).click();
  await (await chooser).setFiles({name: 'receipt.png', mimeType: 'image/png', buffer: photo});
  await button(/^Make the PDF$/).click();
  await page.getByText('Scan is searchable now').waitFor({timeout: 90000});
  await page.goto(site.url);
  await button(/^Search/).click();
  await page.getByRole('textbox').last().fill('landlord');
  await page.getByRole('button', {name: /^Scan \d/}).last().waitFor();
});

/** The Google account picked next, when it is not the first one. */
let other = '';
/** Stands in for the account server and for Google. */
async function accounts(external = {google: true, apple: false, email: true}) {
  const people = {}, now = new Date().toISOString();
  other = '';
  const session = email => {
    const part = value => Buffer.from(JSON.stringify(value)).toString('base64url');
    const user = {id: '11111111-1111-4111-8111-111111111111', aud: 'authenticated', email, user_metadata: {name: people[email]}, app_metadata: {}, created_at: now, last_sign_in_at: now};
    return {access_token: [{alg: 'HS256', typ: 'JWT'}, {sub: user.id, exp: 4e9, email}, {}].map(part).join('.'), token_type: 'bearer', expires_in: 3600, refresh_token: 'r', user};
  };
  await context.route('https://accounts.test/**', async route => {
    const request = route.request(), url = new URL(request.url());
    const reply = (json, status = 200) => route.fulfill({status, json, headers: open});
    if (request.method() === 'OPTIONS') return reply({});
    if (url.pathname.endsWith('/settings')) return external ? reply({external}) : route.abort();
    if (url.pathname.endsWith('/authorize')) {
      const back = new URL(url.searchParams.get('redirect_to'));
      back.searchParams.set('code', 'abc');
      return route.fulfill({status: 302, headers: {location: back.href}});
    }
    if (url.pathname.endsWith('/token')) return reply({...session(other || 'g@example.com'), provider_token: 'drive-pass'});
    const body = request.postDataJSON() ?? {};
    if (url.pathname.endsWith('/otp')) {
      if (body.create_user) people[body.email] = body.data.name;
      return people[body.email] ? reply({}) : reply({code: 'otp_disabled', msg: 'Signups not allowed for otp'}, 422);
    }
    if (url.pathname.endsWith('/verify')) return body.token === '123456' ? reply(session(body.email)) : reply({code: 'otp_expired', msg: 'Token has expired or is invalid'}, 403);
    return reply({});
  });
}

test('shows only the ways to sign in that are on', async () => {
  await accounts({google: true, apple: false, email: false});
  await page.goto(site.url + '/account');
  await button(/^Continue with Google$/).waitFor();
  assert.equal(await button(/^Continue with Apple$/).count(), 0);
  assert.equal(await page.getByLabel('Email', {exact: true}).count(), 0);
  assert.equal(await button(/^Email me a code$/).count(), 0);
  if (process.env.SHOT) await page.screenshot({path: process.env.SHOT});
  await button(/^Continue with Google$/).click();
  await page.getByText('You are signed in').waitFor();
});

test('says so when the account server cannot be reached', async () => {
  await accounts(null);
  await page.goto(site.url + '/account');
  await page.getByText('You seem to be offline').waitFor();
  await accounts();
  await button(/^Try again$/).click();
  await button(/^Email me a code$/).waitFor();
});

test('creates an account with an email code', async () => {
  await accounts();
  await page.goto(site.url + '/account');
  await page.getByLabel('Email', {exact: true}).fill('asha@example.com');
  await button(/^Email me a code$/).click();
  await page.getByText('There is no account for this email yet').waitFor();
  await page.getByLabel('Your name').fill('Asha');
  await button(/^Email me a code$/).click();
  await page.getByLabel('Code from the email').fill('000000');
  await button(/^Create account$/).click();
  await page.getByText('That code is wrong').waitFor();
  await page.getByLabel('Code from the email').fill('123456');
  await button(/^Create account$/).click();
  await page.getByText('Your account is ready').waitFor();
  await page.goto(site.url + '/account');
  await page.getByText('asha@example.com').waitFor();
  const gone = page.waitForRequest(request => request.method() === 'POST' && request.url().endsWith('/rest/v1/rpc/delete_account'));
  await button(/^Delete account/).click();
  await button(/^Delete account/).last().click();
  await gone;
  await page.getByText('Your account was deleted').waitFor();
});

test('saves to Google Drive', async () => {
  await accounts();
  const sent = [];
  await context.route('https://www.googleapis.com/**', route => {
    const request = route.request();
    if (request.method() !== 'OPTIONS') sent.push([request.method(), request.headers().authorization, request.postDataBuffer().subarray(0, 5).toString()]);
    return route.fulfill({json: {id: '1'}, headers: {...open, location: 'https://www.googleapis.com/put'}});
  });
  await openSample();
  await button(/^(Save or share|Share)/).click();
  await button(/^Google Drive/).click();
  // Without an account it leads to signing in, and nothing reaches Google or the account server.
  await button(/^Continue with Google$/).click();
  await page.getByText('You are signed in').waitFor();
  assert.equal(sent.length, 0);
  // Another Google account is picked for Drive. The sign in that leaves behind is removed, the first one stays.
  other = 'drive@example.com';
  const gone = page.waitForRequest(request => request.method() === 'POST' && request.url().endsWith('/rest/v1/rpc/delete_account'));
  await button(/^(Save or share|Share)/).click();
  await button(/^Google Drive/).click();
  const pass = (await gone).headers().authorization.split('.')[1];
  assert.equal(JSON.parse(Buffer.from(pass, 'base64url')).email, 'drive@example.com');
  await page.getByText('Saved to Google Drive').waitFor();
  assert.equal(sent[0][1], 'Bearer drive-pass');
  assert.equal(sent[1][2], '%PDF-');
});

/** Saves the open file from its sheet and returns its bytes. */
async function download() {
  const file = page.waitForEvent('download');
  await button(/^Download/).click();
  return readFile(await (await file).path());
}

test('locks a PDF, and asks for the password to open it', async () => {
  await openSample();
  await button(/^More for this file$/).click();
  await button(/^Lock with a password/).click();
  await page.getByLabel('Password', {exact: true}).fill('blue sky');
  await button(/^Make a locked copy$/).click();
  const locked = await download();
  assert.ok(locked.includes('/Encrypt'));
  await page.goto(site.url);
  const chooser = page.waitForEvent('filechooser');
  await button(/^(Open|Add)/).click();
  await button(/^From this computer/).click();
  await (await chooser).setFiles({name: 'Statement.pdf', mimeType: 'application/pdf', buffer: locked});
  await page.getByLabel('Password', {exact: true}).fill('red sky');
  await button(/^Open PDF$/).click();
  await page.getByText('That is not the password').waitFor();
  await page.getByLabel('Password', {exact: true}).fill('blue sky');
  await button(/^Open PDF$/).click();
  await page.getByTestId('page-1').waitFor();
  await page.getByText('Statement').last().waitFor();
});

test('keeps a read-only PDF locked until its owner password is given', async () => {
  await openSample();
  await button(/^Save or share$/).click();
  const locked = Buffer.from(await encrypt(await download(), {password: 'reader', ownerPassword: 'owner'}));
  await page.goto(site.url);
  const chooser = page.waitForEvent('filechooser');
  await button(/^(Open|Add)/).click();
  await button(/^From this computer/).click();
  await (await chooser).setFiles({name: 'Contract.pdf', mimeType: 'application/pdf', buffer: locked});
  await page.getByLabel('Password', {exact: true}).fill('reader');
  await button(/^Open PDF$/).click();
  await page.getByText('Page 1 of 2, protected').waitFor();
  await button(/^Save or share$/).click();
  assert.ok((await download()).equals(locked), 'it is shared as it came');
  await button(/^Draw$/).click();
  await page.getByLabel('Password', {exact: true}).fill('reader');
  await button(/^Allow changes$/).click();
  await page.getByText('does not allow changes').waitFor();
  await page.getByLabel('Password', {exact: true}).fill('owner');
  await button(/^Allow changes$/).click();
  await page.getByText('You can change this PDF now').waitFor();
  await page.getByText('Draw on the page').waitFor();
  await page.waitForTimeout(500);
  await drawOn('page-1');
  await page.getByRole('button', {name: 'Undo', disabled: false}).last().waitFor();
});

test('blacks out a line in a copy', async () => {
  await openSample();
  await button(/^More for this file$/).click();
  await button(/^Black out private text/).click();
  const sheet = page.getByTestId('page-1').last();
  await button(/^Choose what to hide$/).waitFor();
  await page.waitForTimeout(500);
  const box = await sheet.boundingBox();
  // Finds a line by trying down the page, as the sample can change.
  for (let y = 40; y < 300 && !await page.getByText('Black out 1 place').count(); y += 12) {
    await page.touchscreen.tap(box.x + 60, box.y + y);
    await page.waitForTimeout(80);
  }
  await button(/^Black out 1 place$/).click();
  await button(/^Make the copy$/).click();
  await page.getByText('Save Sample invoice, blacked out.pdf').waitFor();
  const copy = await download();
  assert.ok(!copy.includes('/Font'), 'the copy has no text of any kind');
});

test('shows a magnifier while a finger is held on the page', async () => {
  await openSample();
  await button(/^Highlight$/).click();
  const box = await page.getByTestId('page-1').last().boundingBox();
  await page.mouse.move(box.x + 120, box.y + 300);
  await page.mouse.down();
  await page.getByTestId('magnifier').waitFor();
  const before = await page.getByTestId('magnifier').boundingBox();
  await page.mouse.move(box.x + 180, box.y + 300, {steps: 4});
  const after = await page.getByTestId('magnifier').boundingBox();
  assert.ok(after.x - before.x > 40, 'it follows the finger');
  await page.mouse.up();
  await page.getByTestId('magnifier').waitFor({state: 'detached'});
});

test('goes back to an earlier version and forward again', async () => {
  await openSample();
  await button(/^Draw$/).click();
  await drawOn('page-1');
  const lines = () => page.getByTestId('page-1').last().locator('path[stroke="#1d45d8"]').count();
  const until = async count => { for (let i = 0; i < 60 && await lines() !== count; i++) await page.waitForTimeout(100); assert.equal(await lines(), count); };
  await until(1);
  await button(/^More for this file$/).click();
  await button(/^Changes/).click();
  await button(/^As it was added/).click();
  await page.getByText('Back at: As it was added').waitFor();
  await until(0);
  await button(/^More for this file$/).click();
  await button(/^Changes/).click();
  await button(/^Drawing on page 1/).click();
  await page.getByText('This is the newest version').waitFor();
  await until(1);
});
