// PDF Studio Pro: certificate-based (digital ID) signing.
// Works with node-forge and pdf-lib passed in, so the same code runs in the
// browser and in Node tests. Produces a detached PKCS#7 signature
// (SubFilter adbe.pkcs7.detached, SHA-256) that Acrobat and other readers verify.

import {displaySize, toPagePoint} from './pro-core.mjs';
import {textWriter} from './text-font.mjs';

const SIGNATURE_BYTES = 16384;          // room for the CMS blob, chain included
const BYTE_RANGE_PLACEHOLDER = '**********';

/** Reads a .p12/.pfx digital ID. Throws a readable Error on a wrong password or an ID without a key. */
export function readDigitalId(forge, bytes, password) {
  let p12;
  try {
    const der = forge.util.binary.raw.encode(new Uint8Array(bytes));
    p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(der), false, password);
  } catch (error) {
    if (/mac|password|invalid/i.test(String(error?.message))) throw Error('That password does not open this digital ID.');
    throw Error('This file is not a digital ID (.p12 or .pfx).');
  }
  const keyBags = [
    ...(p12.getBags({bagType: forge.pki.oids.pkcs8ShroudedKeyBag})[forge.pki.oids.pkcs8ShroudedKeyBag] || []),
    ...(p12.getBags({bagType: forge.pki.oids.keyBag})[forge.pki.oids.keyBag] || []),
  ];
  const key = keyBags.find(bag => bag.key)?.key;
  if (!key) throw Error('This digital ID has no private key, so it cannot sign.');
  const certificates = (p12.getBags({bagType: forge.pki.oids.certBag})[forge.pki.oids.certBag] || [])
    .map(bag => bag.cert).filter(Boolean).map(cert => decodeNames(forge, cert));
  const certificate = certificates.find(cert => cert.publicKey?.n?.equals?.(key.n)) || certificates[0];
  if (!certificate) throw Error('This digital ID has no certificate.');
  const chain = certificates.filter(cert => cert !== certificate);
  return {key, certificate, chain, ...describeCertificate(certificate)};
}

const decoded = new WeakSet();
/**
 * forge reads UTF-8 names as raw bytes but encodes them again when it writes a signature.
 * Decoding them once gives readable names, and an issuer that matches the certificate.
 */
function decodeNames(forge, certificate) {
  for (const {attributes} of [certificate.subject, certificate.issuer]) {
    for (const attribute of attributes) {
      if (decoded.has(attribute) || attribute.valueTagClass !== forge.asn1.Type.UTF8) continue;
      decoded.add(attribute);
      try { attribute.value = forge.util.decodeUtf8(attribute.value); } catch { /* already text */ }
    }
  }
  return certificate;
}

function field(name, attribute) {
  return name.getField(attribute)?.value || '';
}

/** Plain facts about a certificate for people to read. */
export function describeCertificate(certificate) {
  const subject = certificate.subject;
  const issuer = certificate.issuer;
  return {
    name: field(subject, 'CN') || field(subject, 'O') || 'Unnamed',
    email: field(subject, 'E') || field(subject, {name: 'emailAddress'}) || '',
    organization: field(subject, 'O'),
    issuerName: field(issuer, 'CN') || field(issuer, 'O') || 'Unknown issuer',
    validFrom: certificate.validity.notBefore,
    validTo: certificate.validity.notAfter,
    selfSigned: subject.hash === issuer.hash,
    serial: certificate.serialNumber,
  };
}

/** Problems that would make a signature fail or look untrusted, worst first. */
export function certificateWarnings(id, now = new Date()) {
  const warnings = [];
  if (now < id.validFrom) warnings.push({level: 'error', text: 'This ID is not valid until ' + id.validFrom.toDateString() + '.'});
  if (now > id.validTo) warnings.push({level: 'error', text: 'This ID expired on ' + id.validTo.toDateString() + '.'});
  if (id.selfSigned) warnings.push({level: 'warning', text: 'This is a self-made ID. Readers will show the signature as valid but its signer as not verified until they trust it.'});
  return warnings;
}

/** Creates a self-signed test digital ID and returns it as .p12 bytes. */
export function createTestId(forge, {name, email = '', password, years = 3, keys = null, now = new Date()}) {
  const pair = keys || forge.pki.rsa.generateKeyPair({bits: 2048, e: 0x10001});
  const certificate = forge.pki.createCertificate();
  certificate.publicKey = pair.publicKey;
  certificate.serialNumber = '01' + forge.util.bytesToHex(forge.random.getBytesSync(15));
  certificate.validity.notBefore = new Date(now.getTime() - 60000);
  certificate.validity.notAfter = new Date(now);
  certificate.validity.notAfter.setFullYear(now.getFullYear() + years);
  const attributes = [{name: 'commonName', value: name, valueTagClass: forge.asn1.Type.UTF8}];
  if (email) attributes.push({name: 'emailAddress', value: email});
  certificate.setSubject(attributes);
  certificate.setIssuer(attributes);
  certificate.setExtensions([
    {name: 'basicConstraints', cA: false},
    {name: 'keyUsage', digitalSignature: true, nonRepudiation: true},
    {name: 'extKeyUsage', emailProtection: true},
  ]);
  certificate.sign(pair.privateKey, forge.md.sha256.create());
  const p12 = forge.pkcs12.toPkcs12Asn1(pair.privateKey, [certificate], password, {algorithm: '3des', friendlyName: name});
  return forge.util.binary.raw.decode(forge.asn1.toDer(p12).getBytes());
}

/** Lines of the visible signature stamp. */
export function appearanceLines(id, {reason, location, date}) {
  const stamp = date.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  return [
    'Digitally signed by ' + id.name,
    'Date: ' + stamp,
    reason ? 'Reason: ' + reason : '',
    location ? 'Location: ' + location : '',
  ].filter(Boolean);
}

/** Where the stamp goes on a page of the given size. */
export function stampRect(pageWidth, pageHeight, corner = 'bottom-right', width = 220, height = 64, margin = 36) {
  const right = corner.endsWith('right');
  const top = corner.startsWith('top');
  return {
    x: Math.max(0, right ? pageWidth - width - margin : margin),
    y: Math.max(0, top ? pageHeight - height - margin : margin),
    width,
    height,
  };
}

/** True when the PDF already holds a signature; re-saving would break it. */
export async function hasSignatures(PDFLib, bytes) {
  const doc = await PDFLib.PDFDocument.load(bytes, {ignoreEncryption: true, updateMetadata: false});
  const acroForm = doc.catalog.lookupMaybe(PDFLib.PDFName.of('AcroForm'), PDFLib.PDFDict);
  const flags = acroForm?.lookupMaybe(PDFLib.PDFName.of('SigFlags'), PDFLib.PDFNumber)?.asNumber() || 0;
  return (flags & 1) === 1;
}

/**
 * Adds a visible stamp and an empty signature field to the PDF and returns
 * bytes with room for the signature, plus where that room is.
 */
export async function preparePdf(PDFLib, bytes, id, {pageIndex = 0, corner = 'bottom-right', reason = '', location = '', date = new Date(), loadFont} = {}) {
  const {PDFDocument, PDFName, PDFNumber, PDFHexString, PDFString, PDFArray, rgb} = PDFLib;
  const doc = await PDFDocument.load(bytes, {updateMetadata: false});
  const page = doc.getPage(Math.min(Math.max(pageIndex, 0), doc.getPageCount() - 1));
  // Work in the page as the reader sees it, so the stamp is upright and visible on turned and cropped pages.
  const rotation = page.getRotation().angle;
  const box = page.getCropBox();
  const visual = displaySize(rotation, box);
  const rect = stampRect(visual.width, visual.height, corner);
  const from = toPagePoint(rotation, box, rect.x, rect.y);
  const to = toPagePoint(rotation, box, rect.x + rect.width, rect.y + rect.height);

  // Visible stamp.
  const lines = appearanceLines(id, {reason, location, date}).map(line => line.length > 46 ? line.slice(0, 45) + '…' : line);
  const [title, ...details] = lines;
  const bold = await textWriter(PDFLib, doc, [title], {fontName: 'HelveticaBold', loadFont});
  const regular = await textWriter(PDFLib, doc, details, {loadFont});
  page.drawRectangle({x: from.x, y: from.y, rotate: PDFLib.degrees(rotation), width: rect.width, height: rect.height, borderColor: rgb(0.06, 0.5, 0.55), borderWidth: 1, color: rgb(0.94, 0.98, 0.98)});
  lines.forEach((line, index) => {
    const point = toPagePoint(rotation, box, rect.x + 8, rect.y + rect.height - 15 - index * 12);
    (index ? regular : bold).draw(page, line, {...point, size: index ? 7.5 : 8.5, angle: rotation, color: rgb(0.06, 0.16, 0.18)});
  });

  // Signature dictionary with placeholders, filled in after saving.
  const context = doc.context;
  const byteRange = PDFArray.withContext(context);
  byteRange.push(PDFNumber.of(0));
  for (let i = 0; i < 3; i++) byteRange.push(PDFName.of(BYTE_RANGE_PLACEHOLDER));
  const signature = context.obj({
    Type: 'Sig',
    Filter: 'Adobe.PPKLite',
    SubFilter: 'adbe.pkcs7.detached',
    ByteRange: byteRange,
    Contents: PDFHexString.of('0'.repeat(SIGNATURE_BYTES * 2)),
    // Hex strings: a bracket or a non-Latin letter in a plain string would damage the file.
    Reason: PDFHexString.fromText(reason || 'Signed'),
    M: PDFString.fromDate(date),
    Name: PDFHexString.fromText(id.name),
    ...(location ? {Location: PDFHexString.fromText(location)} : {}),
  });
  const signatureRef = context.register(signature);
  const widget = context.obj({
    Type: 'Annot',
    Subtype: 'Widget',
    FT: 'Sig',
    Rect: [Math.min(from.x, to.x), Math.min(from.y, to.y), Math.max(from.x, to.x), Math.max(from.y, to.y)],
    V: signatureRef,
    T: PDFString.of('Signature ' + Date.now().toString(36)),
    F: 132, // print + locked
    P: page.ref,
  });
  const widgetRef = context.register(widget);
  const annots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
  if (annots) annots.push(widgetRef);
  else page.node.set(PDFName.of('Annots'), context.obj([widgetRef]));
  const acroForm = doc.getForm().acroForm;
  acroForm.addField(widgetRef);
  acroForm.dict.set(PDFName.of('SigFlags'), PDFNumber.of(3));

  const prepared = await doc.save({useObjectStreams: false});
  return locatePlaceholder(prepared);
}

const encoder = new TextEncoder();
function indexOf(haystack, needle, from = 0) {
  outer: for (let i = from; i <= haystack.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) if (haystack[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}
function lastIndexOf(haystack, needle) {
  outer: for (let i = haystack.length - needle.length; i >= 0; i--) {
    for (let j = 0; j < needle.length; j++) if (haystack[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}

/** Fills in /ByteRange and returns the bytes and the gap where /Contents goes. */
export function locatePlaceholder(bytes) {
  const pdf = new Uint8Array(bytes);
  const rangeText = '/ByteRange [ 0 /' + BYTE_RANGE_PLACEHOLDER + ' /' + BYTE_RANGE_PLACEHOLDER + ' /' + BYTE_RANGE_PLACEHOLDER + ' ]';
  const rangeAt = lastIndexOf(pdf, encoder.encode(rangeText));
  if (rangeAt < 0) throw Error('Signature placeholder not found.');
  const contentsAt = indexOf(pdf, encoder.encode('/Contents <'), rangeAt - 40000 > 0 ? rangeAt - 40000 : 0);
  if (contentsAt < 0) throw Error('Signature contents not found.');
  const start = contentsAt + '/Contents '.length;      // at '<'
  const end = start + 2 + SIGNATURE_BYTES * 2;          // just after '>'
  if (pdf[start] !== 0x3c || pdf[end - 1] !== 0x3e) throw Error('Unexpected signature layout.');
  const range = [0, start, end, pdf.length - end];
  const filled = ('/ByteRange [' + range.join(' ') + ']').padEnd(rangeText.length, ' ');
  if (filled.length > rangeText.length) throw Error('PDF is too large to sign.');
  pdf.set(encoder.encode(filled), rangeAt);
  return {bytes: pdf, range, start, end};
}

/** The bytes covered by the signature: everything except the /Contents gap. */
export function signedBytes({bytes, start, end}) {
  const out = new Uint8Array(bytes.length - (end - start));
  out.set(bytes.subarray(0, start), 0);
  out.set(bytes.subarray(end), start);
  return out;
}

/** Builds the detached PKCS#7 signature and writes it into the gap. */
export function embedSignature(forge, prepared, id, date = new Date()) {
  const content = signedBytes(prepared);
  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(forge.util.binary.raw.encode(content));
  p7.addCertificate(id.certificate);
  for (const cert of id.chain) p7.addCertificate(cert);
  p7.addSigner({
    key: id.key,
    certificate: id.certificate,
    digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      {type: forge.pki.oids.contentType, value: forge.pki.oids.data},
      {type: forge.pki.oids.messageDigest},
      {type: forge.pki.oids.signingTime, value: date},
    ],
  });
  p7.sign({detached: true});
  const hex = forge.util.bytesToHex(forge.asn1.toDer(p7.toAsn1()).getBytes());
  if (hex.length > SIGNATURE_BYTES * 2) throw Error('The certificate chain is too long to fit.');
  const out = new Uint8Array(prepared.bytes);
  out.set(encoder.encode(hex.padEnd(SIGNATURE_BYTES * 2, '0')), prepared.start + 1);
  return out;
}

/** Prepares and signs in one go. */
export async function signPdf(PDFLib, forge, bytes, id, options = {}) {
  const date = options.date || new Date();
  const prepared = await preparePdf(PDFLib, bytes, id, {...options, date});
  return embedSignature(forge, prepared, id, date);
}

/**
 * Checks a signature made by signPdf: the byte range covers the whole file
 * except the signature, the digest matches, and the signer's key signed it.
 */
export function verifySignature(forge, bytes) {
  const pdf = new Uint8Array(bytes);
  const text = new TextDecoder('latin1').decode(pdf);
  const match = [...text.matchAll(/\/ByteRange \[(\d+) (\d+) (\d+) (\d+)\s*\]/g)].at(-1);
  if (!match) return {valid: false, reason: 'No signature found.'};
  const [a, b, c, d] = match.slice(1).map(Number);
  if (a !== 0 || c + d !== pdf.length) return {valid: false, reason: 'The signature does not cover the whole file.'};
  // The zero padding stays: stripping it also cut signatures that end in a zero byte.
  const asn1 = forge.asn1.fromDer(forge.util.hexToBytes(text.slice(b + 1, c - 1)), {parseAllBytes: false});
  const p7 = forge.pkcs7.messageFromAsn1(asn1);
  const signer = p7.rawCapture;
  const content = new Uint8Array(b + d);
  content.set(pdf.subarray(0, b), 0);
  content.set(pdf.subarray(c), b);
  const digest = forge.md.sha256.create().update(forge.util.binary.raw.encode(content)).digest().getBytes();
  const attributes = signer.authenticatedAttributes;
  const digestAttr = attributes.find(attr => forge.asn1.derToOid(attr.value[0].value) === forge.pki.oids.messageDigest);
  if (!digestAttr || digestAttr.value[1].value[0].value !== digest) return {valid: false, reason: 'The document changed after signing.'};
  const set = forge.asn1.create(forge.asn1.Class.UNIVERSAL, forge.asn1.Type.SET, true, attributes);
  const signedAttrs = forge.md.sha256.create().update(forge.asn1.toDer(set).getBytes());
  const certificate = decodeNames(forge, p7.certificates[0]);
  const ok = certificate.publicKey.verify(signedAttrs.digest().getBytes(), signer.signature);
  return ok ? {valid: true, signer: describeCertificate(certificate).name} : {valid: false, reason: 'The signature does not match the certificate.'};
}
