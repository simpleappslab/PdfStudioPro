// Passwords are the one thing pdf-lib cannot do, so they go through QPDF.
import createQpdf from 'qpdf-core';

/** Runs QPDF once on one file. The password never reaches a log. Null means it refused. */
async function qpdf(wasm: Uint8Array, input: Uint8Array, args: string[]) {
  const lines: string[] = [];
  const core = await createQpdf({wasmBinary: wasm, noInitialRun: true, print: line => lines.push(line), printErr: () => {}});
  core.FS.writeFile('/in.pdf', input);
  let exit;
  try { exit = core.callMain(['/in.pdf', ...args]); } catch { return null; }
  // 3 means it worked and QPDF had to repair something on the way.
  if (exit !== 0 && exit !== 3) return null;
  return {lines, output: () => core.FS.readFile('/out.pdf')};
}

/** What a password allows: everything, reading only, or nothing. */
export async function accessWith(wasm: Uint8Array, input: Uint8Array, password: string) {
  const shown = await qpdf(wasm, input, ['--password=' + password, '--show-encryption']);
  // QPDF calls this a success for a wrong password too, so only its own words count.
  if (shown?.lines.includes('Supplied password is owner password')) return 'all';
  return shown?.lines.includes('Supplied password is user password') ? 'read' : 'none';
}
export async function decrypt(wasm: Uint8Array, input: Uint8Array, password: string) {
  return (await qpdf(wasm, input, ['--password=' + password, '--decrypt', '/out.pdf']))?.output() ?? null;
}
export async function encrypt(wasm: Uint8Array, input: Uint8Array, password: string) {
  return (await qpdf(wasm, input, ['--encrypt', '--user-password=' + password, '--owner-password=' + password, '--bits=256', '--', '/out.pdf']))?.output() ?? null;
}
