import {describe, test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {appendFile, cp, mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {lib, root, serve, launch, openApp, openBytes, sample, settled, objects, documentOf, at, tool, DESKTOP, PHONE} from './helpers.mjs';

describe('app', {concurrency: 4}, () => {
let site, browser;
before(async () => { [site, browser] = await Promise.all([serve(), launch()]); });
after(async () => { await browser.close(); await site?.close(); });
const clean = errors => assert.deepEqual(errors.filter(text => !/Service Worker|ERR_CONNECTION_REFUSED/.test(text)), []);

test('scrolling follows the page, search jumps to a match and zoom keeps the place', async () => {
  const {page, context, errors} = await openApp(browser, site.app, await sample({pages: 12}));
  await page.fill('#page-number', '9');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => PDFStudioBridge.page === 9 && document.querySelector('.reader-page[data-page="9"] .page-canvas'));
  // A jump to the end, as from the scroll bar, updates the page number too.
  await page.mouse.move(700, 500);
  await page.mouse.wheel(0, 60000);
  await page.waitForFunction(() => PDFStudioBridge.page === 12);
  await page.fill('#search', 'heading 4');
  await page.waitForFunction(() => document.querySelector('.page-finds [data-active]') && PDFStudioBridge.page === 4);
  await page.click('#zoom-in');
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => PDFStudioBridge.page), 4);
  // Only pages near the screen hold a canvas.
  assert.ok(await page.locator('.page-canvas').count() < 8);
  clean(errors);
  await context.close();
});

for (const [name, options] of [['desktop', DESKTOP], ['phone', PHONE]]) test('organizer reorders, duplicates and deletes: ' + name, async () => {
  const {page, context, errors} = await openApp(browser, site.app, await sample({pages: 3}), options);
  await page.evaluate(() => PDFStudioOrganizer.open());
  await page.waitForSelector('.organizer-sheet canvas');
  const cells = page.locator('.organizer-page');
  await cells.nth(0).focus();
  await page.keyboard.press('Alt+ArrowRight');
  await page.click('[data-action="copy"]');
  await page.click('[data-action="rotate"]');
  await cells.nth(2).click();
  await cells.nth(0).click();
  await page.click('[data-action="trash"]');
  await page.getByRole('button', {name: 'Apply', exact: true}).click();
  await page.waitForFunction(() => PDFStudioBridge.viewer.numPages === 3 && !PDFStudioBridge.busy);
  await settled(page);
  const text = await page.evaluate(async () => Promise.all([1, 2, 3].map(async index => (await (await PDFStudioBridge.viewer.getPage(index)).getTextContent()).items[0].str)));
  assert.deepEqual(text, ['Heading 1', 'Heading 1', 'Heading 3']);
  assert.deepEqual((await documentOf(page)).getPages().map(item => item.getRotation().angle), [0, 90, 0]);
  clean(errors);
  await context.close();
});

test('while nothing is for sale, Pro tools work without a limit and no price shows', async () => {
  const {page, context, errors} = await openApp(browser, site.app, await sample());
  assert.equal(await page.locator('#pro-upgrade, .pro-badge, #pro-dialog').count(), 0);
  assert.doesNotMatch(await page.locator('#pro-tools').textContent(), /Pro\b/);
  for (let use = 1; use <= 5; use++) {
    await page.evaluate(() => [...document.querySelectorAll('#pro-pages button')].find(button => button.textContent === 'Insert blank').click());
    await page.waitForFunction(count => !PDFStudioBridge.busy && PDFStudioBridge.viewer.numPages === count, 2 + use);
  }
  await page.keyboard.press('Control+k');
  await page.fill('#command-palette input', 'pro plans');
  assert.equal(await page.getByRole('option', {name: 'See Pro plans'}).count(), 0);
  clean(errors);
  await context.close();
});

test('a PDF is saved to the person\'s own Google Drive, and asks Google only once an hour', async () => {
  const context = await browser.newContext(PHONE);
  const sent = [];
  let asked = 0, grant = 'https://www.googleapis.com/auth/drive.file';
  // As the site is built with a Google client id.
  await context.route('**/cloud.json*', route => route.fulfill({json: {googleClientId: 'test.apps.googleusercontent.com'}}));
  await context.route('**/app.html', async route => {
    const response = await route.fetch();
    await route.fulfill({response, body: (await response.text()).replace("connect-src 'self'", "connect-src 'self' https://www.googleapis.com")});
  });
  await context.route('https://accounts.google.com/**', route => {
    asked++;
    const query = new URL(route.request().url()).searchParams;
    assert.equal(query.get('scope'), 'https://www.googleapis.com/auth/drive.file');
    const back = new URLSearchParams({state: query.get('state'), access_token: 'pass', expires_in: '3600', scope: grant});
    return route.fulfill({contentType: 'text/html', body: `<script>location.replace(${JSON.stringify(query.get('redirect_uri') + '#' + back)})</script>`});
  });
  const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': 'location'};
  await context.route('https://www.googleapis.com/**', route => {
    const request = route.request();
    if (request.method() === 'POST') {
      assert.equal(request.headers().authorization, 'Bearer pass');
      return route.fulfill({status: 200, headers: {...cors, location: 'https://www.googleapis.com/upload/place'}});
    }
    if (request.method() === 'PUT') sent.push(request.postDataBuffer());
    return route.fulfill({status: 200, headers: cors, json: {id: '1'}});
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.stack));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto(site.app);
  await page.waitForFunction(() => globalThis.PDFStudioEditor);
  await openBytes(page, await sample());
  const save = async () => { await page.click('#shell-more'); await page.getByRole('menuitem', {name: 'Save to Google Drive'}).click(); };
  const says = text => page.waitForFunction(words => document.getElementById('status').textContent.includes(words), text);

  grant = 'openid';
  await save();
  await says('tick the Drive box');
  assert.equal(sent.length, 0);

  grant = 'https://www.googleapis.com/auth/drive.file';
  await save();
  await says('Saved test.pdf to your Google Drive');
  await save();
  await page.waitForFunction(() => !PDFStudioBridge.busy);
  await page.waitForTimeout(300);
  assert.equal(sent.length, 2);
  assert.equal(asked, 2);
  assert.equal((await lib.PDFDocument.load(sent[0])).getPageCount(), 2);
  assert.equal(await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('pdfstudio.drive')).length), 0);
  clean(errors);

  // A made-up answer is ignored.
  const other = await context.newPage();
  await other.goto(site.url + 'drive.html#access_token=evil&state=x&scope=' + encodeURIComponent(grant));
  await other.getByText('This link has already been used').waitFor();
  assert.equal(await other.evaluate(() => localStorage.getItem('pdfstudio.drive-answer')), null);
  await context.close();
});

test('a PDF is opened from the person\'s own Google Drive, through Google\'s chooser', async () => {
  const context = await browser.newContext(PHONE);
  let choice = {action: 'cancel'}, asked = 0, status = 200;
  const built = [], lease = await sample({pages: 3});
  await context.route('**/cloud.json*', route => route.fulfill({json: {googleClientId: '12345-test.apps.googleusercontent.com', googleApiKey: 'the-key'}}));
  await context.route('**/app.html', async route => {
    const response = await route.fetch();
    await route.fulfill({response, body: (await response.text()).replace("connect-src 'self'", "connect-src 'self' https://www.googleapis.com")});
  });
  await context.route('https://accounts.google.com/**', route => {
    asked++;
    const query = new URL(route.request().url()).searchParams;
    const back = new URLSearchParams({state: query.get('state'), access_token: 'pass', expires_in: '3600', scope: query.get('scope')});
    return route.fulfill({contentType: 'text/html', body: `<script>location.replace(${JSON.stringify(query.get('redirect_uri') + '#' + back)})</script>`});
  });
  // Stands in for Google's chooser: it notes how it was set up, then answers as the person would.
  await context.exposeFunction('chosen', setup => { built.push(setup); return choice; });
  await context.route('https://apis.google.com/js/api.js', route => route.fulfill({contentType: 'text/javascript', body: `
    const setup = {}, chain = type => new Proxy(class {}, {construct: () => new Proxy({}, {get: (_, name, self) => (...values) => {
      if (name === 'setVisible') { window.chosen(setup).then(answer => setup.callback(answer)); return self; }
      if (name === 'setCallback') setup.callback = values[0]; else if (name !== 'addView') setup[name] = values[0];
      return self;
    }})});
    window.google = {picker: {DocsView: chain(), PickerBuilder: chain(), ViewId: {DOCS: 'all'}, DocsViewMode: {LIST: 'list'}, Action: {PICKED: 'picked', CANCEL: 'cancel'}}};
    window.gapi = {load: (name, {callback}) => callback()};
  `}));
  await context.route('https://www.googleapis.com/**', route => {
    const request = route.request(), cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*'};
    if (request.method() === 'OPTIONS') return route.fulfill({status: 200, headers: cors});
    assert.equal(request.headers().authorization, 'Bearer pass');
    assert.match(request.url(), /\/drive\/v3\/files\/file%201\?alt=media/);
    return route.fulfill({status, headers: cors, contentType: 'application/pdf', body: Buffer.from(lease)});
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const errors = [];
  context.on('weberror', error => errors.push(error.error().stack));
  page.on('console', message => { if (message.type() === 'error' && !/status of 404/.test(message.text())) errors.push(message.text()); });
  await page.goto(site.app);
  const says = text => page.waitForFunction(words => document.getElementById('status').textContent.includes(words), text);

  await page.click('[data-action="drive"]');
  await says('No PDF was opened');
  assert.equal(asked, 1);
  assert.deepEqual(Object.fromEntries(['setOAuthToken', 'setDeveloperKey', 'setAppId', 'setMimeTypes'].map(name => [name, built[0][name]])),
    {setOAuthToken: 'pass', setDeveloperKey: 'the-key', setAppId: '12345', setMimeTypes: 'application/pdf'});

  // The pass is still good, so the chooser opens without asking Google again.
  choice = {action: 'picked', docs: [{id: 'file 1', name: 'Lease agreement'}]};
  status = 404;
  await page.click('[data-action="drive"]');
  await says('did not allow opening that file');
  status = 200;
  await page.click('[data-action="drive"]');
  await page.waitForFunction(() => PDFStudioBridge.ready && PDFStudioBridge.filename === 'Lease agreement.pdf');
  assert.equal(await page.evaluate(() => PDFStudioBridge.viewer.numPages), 3);
  await page.click('#shell-more');
  assert.ok(await page.getByRole('menuitem', {name: 'Open from Google Drive'}).isVisible());
  assert.equal(asked, 1);
  assert.equal(await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('pdfstudio.drive')).length), 0);
  clean(errors);

  const other = await context.newPage();
  await other.goto(site.url + 'drive-pick.html');
  await other.getByText('This page has already been used').waitFor();
  await context.close();
});

test('signing in with Google or an emailed code, signing out and deleting the account', async () => {
  const server = 'https://p.example', cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*'};
  const context = await browser.newContext(DESKTOP);
  const calls = [];
  let refuse = true, challenge = '', offline = false;
  await context.route('**/cloud.json*', route => route.fulfill({json: {supabaseUrl: server, supabaseKey: 'public'}}));
  await context.route('**/app.html', async route => {
    const response = await route.fetch();
    await route.fulfill({response, body: (await response.text()).replace("connect-src 'self'", "connect-src 'self' " + server)});
  });
  await context.route(server + '/**', async route => {
    const request = route.request(), url = new URL(request.url());
    if (request.method() === 'OPTIONS') return route.fulfill({status: 200, headers: cors});
    if (url.pathname === '/auth/v1/authorize') {
      assert.equal(url.searchParams.get('provider'), 'google');
      assert.equal(url.searchParams.get('code_challenge_method'), 's256');
      challenge = url.searchParams.get('code_challenge');
      const back = url.searchParams.get('redirect_to') + (refuse ? '?error=access_denied' : '?code=the-code');
      return route.fulfill({contentType: 'text/html', body: `<script>location.replace(${JSON.stringify(back)})</script>`});
    }
    if (offline) return route.abort();
    if (url.pathname === '/auth/v1/settings') return route.fulfill({headers: cors, json: {external: {google: true, email: true}}});
    calls.push(url.pathname + url.search);
    assert.equal(request.headers().apikey, 'public');
    if (url.pathname === '/auth/v1/token') {
      const {auth_code: code, code_verifier: secret} = request.postDataJSON();
      assert.equal(code, 'the-code');
      assert.equal(createHash('sha256').update(secret).digest('base64url'), challenge);
      return route.fulfill({headers: cors, json: {access_token: 'pass', refresh_token: 'later', expires_in: 3600, user: {email: 'asha@example.com', user_metadata: {full_name: 'Asha Rao'}}}});
    }
    if (url.pathname === '/auth/v1/otp') {
      assert.deepEqual(request.postDataJSON(), {email: 'ravi@example.com', create_user: true});
      return route.fulfill({headers: cors, json: {}});
    }
    if (url.pathname === '/auth/v1/verify') {
      const {type, email, token} = request.postDataJSON();
      assert.deepEqual([type, email], ['email', 'ravi@example.com']);
      if (token !== '123456') return route.fulfill({status: 403, headers: cors, json: {error_code: 'otp_expired', msg: 'Token has expired or is invalid'}});
      return route.fulfill({headers: cors, json: {access_token: 'pass', refresh_token: 'later', expires_in: 3600, user: {email, user_metadata: {}}}});
    }
    assert.equal(request.headers().authorization, 'Bearer pass');
    return route.fulfill({status: 204, headers: cors});
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const errors = [];
  context.on('weberror', error => errors.push(error.error().stack));
  page.on('console', message => { if (message.type() === 'error' && !/ERR_FAILED|status of 403/.test(message.text())) errors.push(message.text()); });
  await page.goto(site.app);
  const dialog = page.locator('#account-dialog'), opener = page.locator('#shell-account');
  const press = name => dialog.getByRole('button', {name, exact: true}).click();
  const settings = page.locator('#settings-dialog');
  // The profile button opens App settings, and the account is its first row.
  const openAccount = async () => { await opener.click(); await settings.locator('.settings-account button').click(); };
  const signIn = async () => { await openAccount(); await page.waitForTimeout(100); await press('Sign in with Google'); };

  await signIn();
  await dialog.getByText('You are not signed in').waitFor();
  refuse = false;
  await page.waitForTimeout(100);
  await press('Sign in with Google');
  await dialog.waitFor({state: 'hidden'});
  assert.equal(await opener.getAttribute('aria-label'), 'App settings, signed in as asha@example.com');

  // The sign in outlives a reload, and is in the menu while a PDF is open.
  await page.reload();
  await page.waitForFunction(() => globalThis.PDFStudioEditor);
  await openBytes(page, await sample());
  await page.click('#shell-more');
  await page.getByRole('menuitem', {name: 'App settings'}).click();
  await settings.getByRole('button', {name: /Asha Rao/}).click();
  await dialog.getByText('Asha Rao').waitFor();
  await press('Sign out');
  await page.waitForFunction(() => !localStorage.getItem('pdfstudio.session'));
  await page.click('#workspace-home');
  assert.equal(await opener.getAttribute('aria-label'), 'App settings');

  await signIn();
  await dialog.waitFor({state: 'hidden'});
  await openAccount();
  await press('Delete account');
  offline = true;
  await press('Delete account');
  await dialog.getByText('You seem to be offline').waitFor();
  assert.ok(await page.evaluate(() => localStorage.getItem('pdfstudio.session')));
  offline = false;
  await press('Delete account');
  await dialog.waitFor({state: 'hidden'});
  assert.equal(await page.evaluate(() => localStorage.getItem('pdfstudio.session')), null);
  assert.deepEqual(calls, ['/auth/v1/token?grant_type=pkce', '/auth/v1/logout?scope=local', '/auth/v1/token?grant_type=pkce', '/rest/v1/rpc/delete_account']);

  // The same account without Google, through a code sent by email.
  await openAccount();
  await dialog.getByLabel('Email address').fill('ravi@');
  await press('Email me a code');
  await dialog.getByText('Enter a valid email address').waitFor();
  await dialog.getByLabel('Email address').fill('Ravi@example.com');
  await press('Email me a code');
  await dialog.getByLabel('Code from the email').fill('000000');
  await press('Sign in');
  await dialog.getByText('wrong or has expired').waitFor();
  await dialog.getByLabel('Code from the email').fill('123 456');
  await page.keyboard.press('Enter');
  await dialog.waitFor({state: 'hidden'});
  assert.equal(await opener.getAttribute('aria-label'), 'App settings, signed in as ravi@example.com');
  clean(errors);
  await context.close();
});

test('without a Google client id or a server, nothing offers Google Drive, signing requests or Office files', async () => {
  const {page, context, errors} = await openApp(browser, site.app);
  // Accounts alone must not turn on what sends PDFs to a server.
  // The published site may have a Google client id, so this test brings its own settings.
  await page.route('**/cloud.json*', route => route.fulfill({json: {supabaseUrl: 'https://p.example', supabaseKey: 'public'}}));
  await page.reload();
  await page.waitForFunction(() => globalThis.PDFStudioEditor);
  await page.waitForTimeout(200);
  assert.ok(await page.locator('[data-action="merge"]').count());
  assert.equal(await page.locator('.menu-drive:not([hidden]), .menu-drive-open:not([hidden]), [data-action="drive"]').count(), 0);
  assert.ok(await page.locator('#shell-account').isVisible());
  assert.equal(await page.locator('[data-action="request"], [data-action="office"], #home-requests-title').count(), 0);
  clean(errors);
  await context.close();
});

test('unsaved work is offered again after a crash, but not for a tab that is still open', async () => {
  const {page, context, errors} = await openApp(browser, site.app, await sample());
  await tool(page, 'text');
  await page.mouse.click(...await at(page, 1, 200, 300));
  await page.keyboard.type('Do not lose me');
  await page.keyboard.press('Escape');
  await settled(page);
  await page.waitForTimeout(2200);
  const second = await context.newPage();
  await second.goto(site.app);
  await second.waitForTimeout(800);
  assert.equal(await second.locator('.notice').count(), 0);
  await page.close({runBeforeUnload: false});
  await second.reload();
  await second.getByRole('button', {name: 'Restore'}).click();
  await second.waitForFunction(() => PDFStudioEditor.objects.length === 1);
  assert.equal((await objects(second))[0].text, 'Do not lose me');
  clean(errors);
  await context.close();
});

test('every button in the phone dock responds on Home with no PDF open', async () => {
  const context = await browser.newContext(PHONE);
  // iPhones have no file system picker, so the app falls back to a file input there.
  await context.addInitScript(() => { delete window.showOpenFilePicker; });
  const page = await context.newPage();
  await page.goto(site.app);
  const dock = page.locator('.workspace-rail button:visible');
  await dock.first().waitFor();
  assert.deepEqual(await dock.allInnerTexts(), ['Home', 'Open', 'Scan', 'Search']);
  const press = name => page.locator('.workspace-rail').getByRole('button', {name, exact: true}).tap();
  await Promise.all([page.waitForEvent('filechooser'), press('Open')]);
  await press('Scan');
  await page.locator('#scanner').waitFor();
  await page.getByRole('button', {name: 'Close scanner'}).tap();
  await press('Search');
  await page.locator('#command-palette').waitFor();
  await page.getByRole('button', {name: 'Cancel', exact: true}).tap();
  await page.setViewportSize({width: 390, height: 420});
  await page.evaluate(() => document.getElementById('home').scrollTo(0, 9999));
  assert.ok(await page.evaluate(() => document.getElementById('home').scrollTop > 0));
  await press('Home');
  await page.waitForFunction(() => document.getElementById('home').scrollTop === 0);
  // Themes are chosen in App settings only.
  assert.equal(await page.locator('#theme').isVisible(), false);
  await page.locator('#shell-account').tap();
  await page.getByRole('radio', {name: 'Ocean'}).tap();
  assert.equal(await page.evaluate(() => document.body.dataset.theme), 'ocean');
  await context.close();
});

test('App settings open without a server, keep the theme and clear recent files but not the open PDF', async () => {
  const {page, context, errors} = await openApp(browser, site.app);
  await page.route('**/cloud.json*', route => route.fulfill({json: {}}));
  await page.reload();
  await page.waitForFunction(() => globalThis.PDFStudioEditor);
  await openBytes(page, await sample(), 'first.pdf');
  await openBytes(page, await sample(), 'second.pdf');
  const names = () => page.evaluate(() => JSON.parse(localStorage.getItem('pdfstudio.recent')).map(entry => entry.name));
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('pdfstudio.recent') || '[]').length === 2);
  await page.click('#shell-more');
  await page.getByRole('menuitem', {name: 'App settings'}).click();
  const settings = page.getByRole('dialog', {name: 'App settings'});
  assert.equal(await settings.getByRole('button', {name: /Sign in/}).count(), 0);
  await settings.getByRole('button', {name: 'Clear', exact: true}).click();
  await settings.getByRole('button', {name: 'Keep'}).click();
  assert.deepEqual(await names(), ['second.pdf', 'first.pdf']);
  await settings.getByRole('button', {name: 'Clear', exact: true}).click();
  await settings.getByRole('button', {name: 'Clear files'}).click();
  await settings.getByText('Recent files cleared').waitFor();
  assert.deepEqual(await names(), ['second.pdf']);
  await settings.getByRole('radio', {name: 'Paper'}).click();
  await settings.getByRole('button', {name: 'Close'}).click();
  await page.reload();
  await page.waitForFunction(() => globalThis.PDFStudioEditor);
  assert.equal(await page.evaluate(() => document.body.dataset.theme), 'paper');
  await page.locator('#shell-account').click();
  assert.ok(await settings.getByRole('radio', {name: 'Paper'}).isChecked());
  clean(errors);
  await context.close();
});

test('printing prepares every page and cleans up', async () => {
  const {page, context, errors} = await openApp(browser, site.app, await sample());
  await page.evaluate(() => { globalThis.print = () => { globalThis.printed = document.querySelectorAll('#print-sheet img').length; dispatchEvent(new Event('afterprint')); }; return PDFStudioPrint(); });
  assert.deepEqual(await page.evaluate(() => [globalThis.printed, document.querySelectorAll('#print-sheet').length]), [2, 0]);
  clean(errors);
  await context.close();
});

// Notes, for every frame drawn while the app starts, which screen a person sees.
const watchStart = () => {
  const seen = globalThis.screensSeen = [];
  // checkVisibilityCSS is the name Chrome used before version 121.
  const visible = selector => { const node = document.querySelector(selector); return Boolean(node?.checkVisibility({visibilityProperty: true, checkVisibilityCSS: true})); };
  (function look() {
    const screen = visible('#empty') ? 'engine start' : visible('#home .home-hero') ? 'home' : visible('.reader-page') ? 'document' : 'frame';
    const moving = (document.getElementById('home')?.getAnimations() || []).length ? ' moving' : '';
    if (document.body && seen.at(-1) !== screen + moving) seen.push(screen + moving);
    requestAnimationFrame(look);
  })();
};
for (const [name, options] of [['desktop', DESKTOP], ['phone', PHONE]]) for (const [address, last] of [['', 'home'], ['#sample', 'document']]) {
  test(`the app starts with one screen, not two: ${name} ${last}`, async () => {
    const context = await browser.newContext({...options, colorScheme: 'dark'});
    // Scripts that take a moment, as on a real connection, leave time for a wrong first screen to be drawn.
    await context.route(/\.(?:mjs|js)\b/, async route => { await new Promise(resolve => setTimeout(resolve, 60)); await route.continue(); });
    await context.addInitScript(watchStart);
    const page = await context.newPage();
    await page.goto(site.app + address);
    await page.waitForFunction(screen => globalThis.screensSeen.includes(screen), last);
    await page.waitForTimeout(400);
    assert.deepEqual((await page.evaluate(() => globalThis.screensSeen)).filter(screen => screen !== 'frame'), [last]);
    assert.equal(await page.evaluate(() => document.getElementById('pdf-app').hasAttribute('data-starting')), false);
    await context.close();
  });
}

test('a broken Home script still leaves a screen to work with', async () => {
  const context = await browser.newContext(DESKTOP);
  await context.route('**/home.mjs*', route => route.abort());
  const page = await context.newPage();
  await page.goto(site.app);
  await page.locator('#empty-open').waitFor();
  await context.close();
});

test('a new version waits for the next start instead of reloading the page in use', async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'pagebrisk-'));
  await cp(root, folder, {recursive: true});
  const own = await serve(folder);
  const {page, context, errors} = await openApp(browser, own.app, null, {viewport: {width: 1200, height: 800}});
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await page.reload();
  await page.waitForFunction(() => globalThis.PDFStudioInstall && navigator.serviceWorker.controller);
  await page.waitForTimeout(300);
  let loads = 0;
  page.on('load', () => loads++);
  await appendFile(path.join(folder, 'sw.js'), '\n// next version\n');
  await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration()).update(); });
  await page.waitForTimeout(2500);
  assert.equal(loads, 0);
  assert.ok(await page.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration()).waiting)));
  await page.reload();
  await page.waitForFunction(async () => { const all = await navigator.serviceWorker.getRegistration(); return all.active?.state === 'activated' && !all.waiting && !all.installing; });
  await page.locator('#home .home-hero').waitFor();
  clean(errors);
  await context.close();
  await own.close();
  await rm(folder, {recursive: true});
});

test('works offline after the first visit', async () => {
  const own = await serve();
  const {page, context, errors} = await openApp(browser, own.app, null, {viewport: {width: 1200, height: 800}});
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await own.close();
  await page.reload();
  await page.waitForFunction(() => globalThis.PDFStudioEditor);
  // The front page is not kept, so the app opens there instead.
  await page.goto(own.url);
  await page.waitForFunction(() => globalThis.PDFStudioEditor);
  await openBytes(page, await sample());
  await tool(page, 'textedit');
  await page.waitForSelector('.edit-line');
  clean(errors);
  await context.close();
});
});
