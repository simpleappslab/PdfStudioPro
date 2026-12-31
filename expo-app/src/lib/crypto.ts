import * as Crypto from 'expo-crypto';

// Signing in needs these to prove that the app that asked is the app that gets the answer.
const now = (globalThis.crypto ?? {}) as any;
if (!now.getRandomValues || !now.subtle) {
  const filled = {
    getRandomValues: now.getRandomValues?.bind(now) ?? Crypto.getRandomValues,
    randomUUID: now.randomUUID?.bind(now) ?? Crypto.randomUUID,
    subtle: now.subtle ?? {digest: (_name: string, data: Uint8Array<ArrayBuffer>) => Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, data)},
  };
  Object.defineProperty(globalThis, 'crypto', {value: filled, configurable: true, writable: true});
}
