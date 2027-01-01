// Checks the APK on a running emulator: opens a PDF from another app, saves, shares, prints and goes back.
// The file picker comes last, because emulators do not reliably leave it with Back.
// Usage: node tests/app/android.mjs <app.apk> <folder for screenshots>
import {execFileSync} from 'node:child_process';
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {sample} from '../e2e/helpers.mjs';

const [apk, out] = process.argv.slice(2);
const APP = 'com.simpleappslab.pdfstudiopro';
const adb = (...args) => execFileSync('adb', args, {encoding: 'utf8', maxBuffer: 1 << 26});
const shell = command => adb('shell', command);
const pause = time => new Promise(resolve => setTimeout(resolve, time));
async function until(what, ready, tries = 40) {
  for (let count = 0; count < tries; count++) {
    try { const value = await ready(); if (value) return value; } catch { /* not yet */ }
    await pause(500);
  }
  throw Error('Timed out: ' + what);
}
const screenshot = async name => writeFile(out + '/' + name + '.png', execFileSync('adb', ['exec-out', 'screencap', '-p'], {maxBuffer: 1 << 26}));
const front = () => /topResumedActivity=.*?\s(\S+\/\S+)/.exec(shell('dumpsys activity activities'))?.[1] || '';

/** Presses Back until the app is in front: a screen that is still opening ignores the first press. */
async function leave(what) {
  await pause(1500);
  await until('the app after ' + what, async () => {
    if (front().startsWith(APP)) return true;
    shell('input keyevent BACK');
    await pause(1500);
    return front().startsWith(APP);
  }, 8);
  await pause(500);
}

await mkdir(out, {recursive: true});
await writeFile(out + '/Lease agreement.pdf', await sample({pages: 3}));
// A slow emulator's own launcher can stop responding. The dialog Android shows then takes the Back presses meant
// for the app, so keep it away. If this app itself hung or crashed, the checks below would still fail.
shell('settings put global hide_error_dialogs 1');
// The emulator has web view 113. Until 116, the web view kept a font from Google Play services open after a start, so
// Android closed the app when Play services restarted, as it does on a new emulator. Phones have a newer web view.
shell("echo '_ --disable-features=AndroidDownloadableFontsMatching' > /data/local/tmp/webview-command-line");
adb('install', '-r', apk);
// Shared storage is mounted a little after the phone says it has started, and refuses files until then.
await until('shared storage', () => adb('push', out + '/Lease agreement.pdf', '/sdcard/Download/Lease agreement.pdf') || true, 120);
shell('content call --uri content://media --method scan_volume --arg external_primary');
const id = await until('the PDF is known to Android', () => /_id=(\d+)/.exec(shell(`content query --uri content://media/external/file --projection _id --where "_display_name='Lease agreement.pdf'"`))?.[1]);

// A start from the Home Screen first: the app must work without the network.
shell('cmd connectivity airplane-mode enable');
shell(`am start -W -n ${APP}/.MainActivity`);

let socket, next = 1;
const answers = new Map();
async function connect() {
  const pid = shell('pidof ' + APP).trim();
  adb('forward', 'tcp:9222', 'localabstract:webview_devtools_remote_' + pid);
  const [page] = await (await fetch('http://127.0.0.1:9222/json')).json();
  socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  socket.onmessage = ({data}) => { const message = JSON.parse(data); answers.get(message.id)?.resolve(message); answers.delete(message.id); };
  // Without this, a web view that goes away leaves the check waiting for an answer, and it ends without saying why.
  socket.onclose = () => { for (const {reject} of answers.values()) reject(Error('The web view closed the connection')); answers.clear(); };
  return true;
}
async function run(expression) {
  const {result} = await new Promise((resolve, reject) => {
    if (socket.readyState !== WebSocket.OPEN) return reject(Error('The web view closed the connection'));
    answers.set(next, {resolve, reject});
    socket.send(JSON.stringify({id: next++, method: 'Runtime.evaluate', params: {expression, awaitPromise: true, returnByValue: true, userGesture: true}}));
  });
  if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
}
try {
  await until('the web view answers', connect);
  await until('Home', () => run("Boolean(globalThis.PDFStudioEditor) && !document.querySelector('#home').hidden"));
  await pause(2500);
  await screenshot('1-home');

  shell(`am start -W -a android.intent.action.VIEW -t application/pdf -d content://media/external/file/${id} --grant-read-uri-permission -n ${APP}/.MainActivity`);
  const result = await run(await readFile(new URL('in-app.js', import.meta.url), 'utf8'));
  console.log(result);
  assert.ok(result.ok, result.error);
  assert.equal(result.name, 'Lease agreement.pdf');
  assert.equal(result.pages, 3);
  assert.equal(result.platform, 'android');
  assert.equal(result.frame.overflow, 0);
  await pause(500);
  await screenshot('2-document');
  assert.match(shell("ls -l '/sdcard/Documents/PDF Studio Pro/'"), /Lease agreement\.pdf/);

  await run("document.querySelector('.menu-share').click()");
  await until('the share sheet', () => !front().startsWith(APP));
  await pause(1500);
  await screenshot('3-share');
  await leave('sharing');
  await until('sharing is over', () => run('!PDFStudioBridge.busy'));

  await run("void PDFStudioPrint()");
  await until('the print screen', () => /printspooler/.test(front()));
  await pause(1500);
  await screenshot('4-print');
  await leave('printing');

  // Google Play services updates itself in the background. That must not close the app and lose the open document.
  const before = shell('pidof ' + APP).trim();
  console.log('Depends on: ' + (shell('dumpsys activity processes ' + APP).match(/^.*(?:conProviders|ContentProviderRecord).*$/gm) || ['no other app']).join('\n'));
  shell('am force-stop com.google.android.gms');
  await pause(4000);
  assert.equal(shell(`pidof ${APP} || true`).trim(), before, 'the app closed with Google Play services');
  assert.ok(await run("document.querySelector('#home').hidden"), 'the document is still open');

  shell('input keyevent BACK');
  await until('Home after Back', () => run("!document.querySelector('#home').hidden"));
  shell('input keyevent BACK');
  await until('Back leaves the app', () => !front().startsWith(APP));
  assert.ok(shell('pidof ' + APP).trim(), 'the app keeps running');

  shell(`am start -W -n ${APP}/.MainActivity`);
  await until('the app again', () => front().startsWith(APP));
  await run("document.querySelector('#open').click()");
  await until('the file picker', () => /documentsui/.test(front()));
  console.log('Android app checks passed.');
} catch (error) {
  await screenshot('failure').catch(() => {});
  const log = adb('logcat', '-d', '-t', '4000');
  await writeFile(out + '/logcat.txt', log).catch(() => {});
  console.error('Focus: ' + shell('dumpsys window | grep -E mCurrentFocus'));
  console.error(log.split('\n').filter(line => /Capacitor|chromium|AndroidRuntime|UriGrants|START u0/.test(line)).slice(-80).join('\n'));
  // Android keeps the reason for every exit.
  console.error(shell('dumpsys activity exit-info ' + APP));
  console.error(shell("logcat -d -b events,system | grep -E 'am_(kill|proc_died|crash|anr)|Killing|Force stopping' | tail -40"));
  console.error(error, 'In front: ' + front());
  process.exitCode = 1;
} finally { socket?.close(); }
