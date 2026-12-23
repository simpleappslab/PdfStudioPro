// PDF Studio Pro: sign with a digital ID (certificate-based signature), on the device.
import {
  readDigitalId, createTestId, certificateWarnings, signPdf, verifySignature, hasSignatures,
} from './sign-core.mjs';

const app = document.getElementById('pdf-app');
const bridge = () => globalThis.PDFStudioBridge;
const REASONS = ['Approved', 'I am the author of this document', 'I have reviewed this document', 'I agree to the terms', 'Received'];
const CORNERS = [['bottom-right', 'Bottom right'], ['bottom-left', 'Bottom left'], ['top-right', 'Top right'], ['top-left', 'Top left']];

function el(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (name === 'text') node.textContent = value;
    else if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else if (value === true) node.setAttribute(name, '');
    else if (value !== false && value != null) node.setAttribute(name, value);
  }
  node.append(...children.filter(child => child != null && child !== false));
  return node;
}

let forgeReady;
function loadForge() {
  forgeReady ??= new Promise((resolve, reject) => {
    if (globalThis.forge) { resolve(globalThis.forge); return; }
    const script = el('script', {src: 'vendor/forge.min.js'});
    script.onload = () => resolve(globalThis.forge);
    script.onerror = () => { forgeReady = null; reject(Error('Could not load the signing library.')); };
    document.head.append(script);
  });
  return forgeReady;
}

// ---- Markup ---------------------------------------------------------------

const idFile = el('input', {id: 'sign-id-file', type: 'file', accept: '.p12,.pfx,application/x-pkcs12'});
const idPassword = el('input', {id: 'sign-id-password', type: 'password', autocomplete: 'off'});
const unlockButton = el('button', {type: 'button', class: 'primary', onclick: () => unlock()}, 'Unlock ID');
const idError = el('p', {class: 'sign-error', role: 'alert'});
const testName = el('input', {id: 'sign-test-name', autocomplete: 'name', maxlength: '80'});
const testEmail = el('input', {id: 'sign-test-email', type: 'email', autocomplete: 'email', maxlength: '120'});
const testPassword = el('input', {id: 'sign-test-password', type: 'password', autocomplete: 'new-password', minlength: '6'});
const createButton = el('button', {type: 'button', onclick: () => createTest()}, 'Create test ID');
const testForm = el('details', {class: 'sign-test'},
  el('summary', {text: 'No digital ID? Create a test one'}),
  el('p', {class: 'sign-note', text: 'Good for trying signing. For legally recognised signatures, use an ID from a trusted certificate authority or your organisation.'}),
  el('label', {for: 'sign-test-name'}, 'Your name'), testName,
  el('label', {for: 'sign-test-email'}, 'Email (optional)'), testEmail,
  el('label', {for: 'sign-test-password'}, 'Password to protect it (6+ characters)'), testPassword,
  createButton);
const chooseStep = el('section', {class: 'sign-step', 'aria-labelledby': 'sign-choose-title'},
  el('h3', {id: 'sign-choose-title', text: 'Your digital ID'}),
  el('label', {for: 'sign-id-file'}, 'Digital ID file (.p12 or .pfx)'), idFile,
  el('label', {for: 'sign-id-password'}, 'Password'), idPassword,
  unlockButton, idError, testForm);

const idCard = el('div', {class: 'sign-id-card'});
const downloadTest = el('button', {type: 'button', hidden: true, onclick: () => saveTestId()}, 'Download this test ID (.p12)');
const reason = el('select', {id: 'sign-reason'}, ...REASONS.map(text => el('option', {value: text, text})));
const location = el('input', {id: 'sign-location', maxlength: '60', placeholder: 'e.g. Pune'});
const pageChoice = el('select', {id: 'sign-page'});
const corner = el('select', {id: 'sign-corner'}, ...CORNERS.map(([value, text]) => el('option', {value, text})));
const existingWarning = el('p', {class: 'sign-warning', hidden: true, text: 'This PDF is already signed. Signing it here saves a new copy, which makes the earlier signatures invalid.'});
const signError = el('p', {class: 'sign-error', role: 'alert'});
const signButton = el('button', {type: 'button', class: 'primary', onclick: () => sign()}, 'Sign & save');
const signStep = el('section', {class: 'sign-step', hidden: true, 'aria-labelledby': 'sign-options-title'},
  el('h3', {id: 'sign-options-title', text: 'Signing as'}),
  idCard,
  el('button', {type: 'button', class: 'sign-link', onclick: () => resetId()}, 'Use a different ID'),
  downloadTest,
  el('div', {class: 'sign-grid'},
    el('label', {for: 'sign-reason'}, 'Reason', reason),
    el('label', {for: 'sign-location'}, 'Location (optional)', location),
    el('label', {for: 'sign-page'}, 'Page', pageChoice),
    el('label', {for: 'sign-corner'}, 'Stamp position', corner)),
  existingWarning, signError);

const dialog = el('dialog', {id: 'sign-dialog', 'aria-labelledby': 'sign-title'},
  el('div', {class: 'sign-head'},
    el('h2', {id: 'sign-title', text: 'Sign with a digital ID'}),
    el('p', {text: 'A certificate-based signature seals the PDF: any later change shows as tampering. Your ID never leaves this device.'})),
  chooseStep, signStep,
  el('div', {class: 'sign-actions'},
    el('button', {type: 'button', onclick: () => dialog.close()}, 'Cancel'),
    signButton));
app.append(dialog);

// ---- Behaviour ------------------------------------------------------------

let id = null;
let testBytes = null;

function setBusy(button, busy, label) {
  button.disabled = busy;
  if (label) button.textContent = label;
}

function showId() {
  const warnings = certificateWarnings(id);
  idCard.replaceChildren(
    el('strong', {text: id.name}),
    id.email ? el('span', {text: id.email}) : null,
    el('span', {text: 'Issued by ' + (id.selfSigned ? 'itself (test ID)' : id.issuerName)}),
    el('span', {text: 'Valid until ' + id.validTo.toLocaleDateString(undefined, {day: 'numeric', month: 'short', year: 'numeric'})}),
    ...warnings.map(warning => el('p', {class: warning.level === 'error' ? 'sign-error' : 'sign-warning', text: warning.text})));
  signButton.disabled = warnings.some(warning => warning.level === 'error');
  chooseStep.hidden = true;
  signStep.hidden = false;
  downloadTest.hidden = !testBytes;
  reason.focus();
}

function resetId() {
  id = null;
  testBytes = null;
  idPassword.value = '';
  chooseStep.hidden = false;
  signStep.hidden = true;
  signButton.disabled = true;
  idFile.focus();
}

async function unlock() {
  idError.textContent = '';
  const file = idFile.files[0];
  if (!file) { idError.textContent = 'Choose your digital ID file first.'; return; }
  setBusy(unlockButton, true, 'Unlocking…');
  try {
    const forge = await loadForge();
    id = readDigitalId(forge, new Uint8Array(await file.arrayBuffer()), idPassword.value);
    testBytes = null;
    showId();
  } catch (error) {
    idError.textContent = error.message;
  } finally {
    setBusy(unlockButton, false, 'Unlock ID');
    idPassword.value = '';
  }
}

async function createTest() {
  idError.textContent = '';
  const name = testName.value.trim();
  if (!name) { idError.textContent = 'Enter your name for the test ID.'; testName.focus(); return; }
  if (testPassword.value.length < 6) { idError.textContent = 'Use a password of at least 6 characters.'; testPassword.focus(); return; }
  setBusy(createButton, true, 'Creating… this takes a few seconds');
  try {
    const forge = await loadForge();
    const keys = await new Promise((resolve, reject) =>
      forge.pki.rsa.generateKeyPair({bits: 2048, workers: -1, workerScript: 'vendor/prime.worker.min.js'}, (error, pair) => error ? reject(error) : resolve(pair)));
    testBytes = createTestId(forge, {name, email: testEmail.value.trim(), password: testPassword.value, keys});
    id = readDigitalId(forge, testBytes, testPassword.value);
    testPassword.value = '';
    showId();
  } catch (error) {
    idError.textContent = 'Could not create the test ID: ' + error.message;
  } finally {
    setBusy(createButton, false, 'Create test ID');
  }
}

function saveTestId() {
  if (!testBytes) return;
  const name = id.name.replace(/[^\p{L}\p{M}\p{N}_ .-]+/gu, '').trim() || 'My';
  bridge().download(testBytes, name + ' test ID.p12', 'application/x-pkcs12');
}

async function sign() {
  const studio = bridge();
  if (!studio?.ready || !id) return;
  signError.textContent = '';
  if (studio.encrypted) {
    signError.textContent = 'This PDF has a password. Choose Remove password under Compress and protect, then sign it.';
    return;
  }
  setBusy(signButton, true, 'Signing…');
  try {
    const forge = await loadForge();
    const signed = await signPdf(studio.lib, forge, await studio.cleanData(), id, {
      pageIndex: Number(pageChoice.value),
      corner: corner.value,
      reason: reason.value,
      location: location.value.trim(),
    });
    const check = verifySignature(forge, signed);
    if (!check.valid) throw Error(check.reason);
    const name = studio.name + ' (signed).pdf';
    studio.download(signed, name, 'application/pdf');
    dialog.close();
    studio.status('Signed by ' + check.signer + ' and saved as ' + name + '. Keep that file as it is: any edit breaks the seal.');
  } catch (error) {
    signError.textContent = 'Could not sign: ' + (error?.message || error);
  } finally {
    setBusy(signButton, false, 'Sign & save');
  }
}

export async function openSigning() {
  const studio = bridge();
  if (!studio?.ready) { studio?.status('Open a PDF first.'); return; }
  const count = studio.viewer.numPages;
  pageChoice.replaceChildren(...Array.from({length: count}, (_, index) => el('option', {value: String(index), text: 'Page ' + (index + 1) + (index + 1 === studio.page ? ' (this page)' : index === count - 1 ? ' (last)' : '')})));
  pageChoice.value = String(count - 1);
  existingWarning.hidden = true;
  signError.textContent = '';
  if (!id) resetId(); else showId();
  dialog.showModal();
  try { existingWarning.hidden = !(await hasSignatures(studio.lib, studio.data)); } catch { /* unreadable: the engine will say so */ }
}

globalThis.PDFStudioSigning = Object.freeze({open: openSigning});
