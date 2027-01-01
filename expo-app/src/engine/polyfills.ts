// PDF.js 6 uses a few newer language features. iOS 16.4 to 17.3 and older Android WebViews lack them.
import 'regenerator-runtime/runtime';

const define = (target: object, name: string, value: unknown) => {
  if (!(name in target)) Object.defineProperty(target, name, {value, writable: true, configurable: true});
};

define(Promise, 'withResolvers', function withResolvers() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return {promise, resolve, reject};
});
define(Promise, 'try', (run: (...args: unknown[]) => unknown, ...args: unknown[]) => new Promise(resolve => resolve(run(...args))));

// Without a real worker nothing needs the old buffer to be emptied, so a copy is enough.
const transfer = function transfer(this: ArrayBuffer, length = this.byteLength) {
  const result = new Uint8Array(length);
  result.set(new Uint8Array(this, 0, Math.min(length, this.byteLength)));
  return result.buffer;
};
define(ArrayBuffer.prototype, 'transfer', transfer);
define(ArrayBuffer.prototype, 'transferToFixedLength', transfer);
