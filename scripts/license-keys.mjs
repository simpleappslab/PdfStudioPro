#!/usr/bin/env node
// Offline licence keys for PDF Studio Pro.
//
//   node scripts/license-keys.mjs init
//       Creates license-private.pem (keep it secret, never commit it) and prints the
//       public key to paste into ui/plans.config.mjs as licensePublicKey.
//
//   node scripts/license-keys.mjs issue <plan> <customer-ref> [days]
//       plan is pro, lifetime or team. Omit days for a key that never expires.
//       Example: node scripts/license-keys.mjs issue pro order-1042 365
//
// Set LICENSE_PRIVATE_KEY_FILE to use a key stored elsewhere.
import {createPrivateKey, createPublicKey, generateKeyPairSync, sign} from 'node:crypto';
import {existsSync, readFileSync, writeFileSync} from 'node:fs';

const keyFile = process.env.LICENSE_PRIVATE_KEY_FILE || 'license-private.pem';
const b64url = buffer => Buffer.from(buffer).toString('base64url');
const rawPublicKey = privateKey => createPublicKey(privateKey).export({format: 'jwk'}).x;

const [command, plan, customer, days] = process.argv.slice(2);

if (command === 'init') {
  if (existsSync(keyFile)) throw Error(keyFile + ' already exists. Move it away to create a new key pair.');
  const {privateKey} = generateKeyPairSync('ed25519');
  writeFileSync(keyFile, privateKey.export({format: 'pem', type: 'pkcs8'}), {mode: 0o600});
  console.log('Private key written to ' + keyFile + '. Back it up and keep it out of git.');
  console.log('licensePublicKey: ' + rawPublicKey(privateKey));
} else if (command === 'issue') {
  if (!['pro', 'lifetime', 'team'].includes(plan) || !customer) {
    throw Error('Usage: node scripts/license-keys.mjs issue <pro|lifetime|team> <customer-ref> [days]');
  }
  const privateKey = createPrivateKey(readFileSync(keyFile));
  const payload = {plan, sub: customer, iat: new Date().toISOString()};
  if (days) payload.exp = new Date(Date.now() + Number(days) * 86400000).toISOString();
  const body = b64url(JSON.stringify(payload));
  const signature = b64url(sign(null, Buffer.from(body), privateKey));
  console.log('PSP1.' + body + '.' + signature);
} else {
  console.log('Usage: node scripts/license-keys.mjs init | issue <plan> <customer-ref> [days]');
}
