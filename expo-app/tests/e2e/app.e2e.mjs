// Uses the exported app at phone size. Build it with EXPO_PUBLIC_SUPABASE_URL=https://accounts.test first.
import assert from 'node:assert/strict';
import path from 'node:path';
import {after, afterEach, before, beforeEach, test} from 'node:test';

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

test('marks up and signs a PDF', async () => {
  await openSample();
  await button(/^Draw$/).click();
  await drawOn('page-1');
  await page.getByRole('button', {name: 'Undo', disabled: false}).last().waitFor();
  await button(/^Sign$/).click();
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

/** Stands in for the account server and for Google. */
async function accounts() {
  const people = {};
  const session = email => {
    const part = value => Buffer.from(JSON.stringify(value)).toString('base64url');
    const user = {id: '11111111-1111-4111-8111-111111111111', aud: 'authenticated', email, user_metadata: {name: people[email]}, app_metadata: {}};
    return {access_token: [{alg: 'HS256', typ: 'JWT'}, {sub: user.id, exp: 4e9, email}, {}].map(part).join('.'), token_type: 'bearer', expires_in: 3600, refresh_token: 'r', user};
  };
  await context.route('https://accounts.test/**', async route => {
    const request = route.request(), url = new URL(request.url());
    const reply = (json, status = 200) => route.fulfill({status, json, headers: open});
    if (request.method() === 'OPTIONS') return reply({});
    if (url.pathname.endsWith('/settings')) return reply({external: {google: true, apple: false}});
    if (url.pathname.endsWith('/authorize')) {
      const back = new URL(url.searchParams.get('redirect_to'));
      back.searchParams.set('code', 'abc');
      return route.fulfill({status: 302, headers: {location: back.href}});
    }
    if (url.pathname.endsWith('/token')) return reply({...session('g@example.com'), provider_token: 'drive-pass'});
    const body = request.postDataJSON() ?? {};
    if (url.pathname.endsWith('/otp')) {
      if (body.create_user) people[body.email] = body.data.name;
      return people[body.email] ? reply({}) : reply({code: 'otp_disabled', msg: 'Signups not allowed for otp'}, 422);
    }
    if (url.pathname.endsWith('/verify')) return body.token === '123456' ? reply(session(body.email)) : reply({code: 'otp_expired', msg: 'Token has expired or is invalid'}, 403);
    return reply({});
  });
}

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
  await page.getByText('Saved to Google Drive').waitFor();
  assert.equal(sent[0][1], 'Bearer drive-pass');
  assert.equal(sent[1][2], '%PDF-');
});
