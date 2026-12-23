// Fixes for the PDF engine that note-studio-pro ships. Each entry replaces an exact piece of
// the upstream source, so the build stops if upstream changes and a fix needs another look.

/** pdf-studio.html */
export const pageFixes = [
  // Enter (Go on a phone keyboard) presses a form's first submit button. That was Cancel.
  ['<button class="button" value="cancel" formnovalidate>Cancel</button>',
    '<button class="button" type="button" id="password-cancel">Cancel</button>'],
  ['  <script defer src="vendor/ocr/fontkit.js"></script>',
    '  <script defer src="vendor/regenerator-runtime.js"></script>\n  <script defer src="vendor/ocr/fontkit.js"></script>'],
  // There is no Notes app on this site: the button reloaded the page and lost the open PDF.
  ['<button data-op="ocr-note">Open OCR in Notes</button>', ''],
];

/** pdf-studio.mjs */
export const engineFixes = [
  ["throw Error('Input exceeds the 50 MiB file limit.')", "throw Error('This file is over the 50 MB limit.')"],
  ["  dialog.returnValue = 'cancel';\n",
    "  dialog.returnValue = 'cancel';\n  $('password-cancel').onclick = () => dialog.close('cancel');\n"],
  // Scanning twice listed and counted every region twice.
  ["      if (ignoredText.has(text)) continue;\n",
    "      if (ignoredText.has(text)) continue;\n      if (regions.some(old => old.index === row.index && old.text === text && String(old.box) === String(row.box))) continue;\n"],
  ["'allnote-batch.zip'", "'pdf-studio-batch.zip'"],
  // Finished files could not be run again with another operation.
  ["$('batch-zip').onclick = () => {", `for (const id of ['batch-operation', 'batch-value', 'batch-password', 'batch-language', 'batch-review']) {
  $(id).addEventListener('change', () => {
    if (batchController) return;
    for (const item of batch) {
      item.status = 'Queued';
      item.error = '';
    }
    drawBatch();
  });
}
$('batch-zip').onclick = () => {`],
  // A file dropped beside the page made the browser leave the app and open the file itself.
  ["window.addEventListener('beforeunload', event => {", `window.addEventListener('dragover', event => {
  if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
});
window.addEventListener('drop', event => {
  if (event.defaultPrevented || !event.dataTransfer?.files.length) return;
  event.preventDefault();
  if (busy || document.querySelector('dialog[open]') || !$('compare-workspace').hidden) return;
  const files = [...event.dataTransfer.files];
  if (!$('batch-workspace').hidden) enqueue(files);
  else if (confirmReplacement()) void run(() => openFile(files[0]));
});
window.addEventListener('beforeunload', event => {`],
];

/** pdf-batch.mjs */
export const batchFixes = [
  // A retry kept the previous attempt's error and result.
  ["      item.status = 'Processing';\n",
    "      item.status = 'Processing';\n      item.error = '';\n      outputSize -= item.result?.bytes.length || 0;\n      item.result = null;\n"],
];

/** pdf-studio-core.js */
export const coreFixes = [
  // A tiny text file was told that a PDF must be "between 5 bytes and 50 MiB".
  ["if(!(bytes instanceof Uint8Array)||bytes.length<5||bytes.length>MAX_BYTES)throw Error('PDF must be between 5 bytes and 50 MiB.');",
    "if(!(bytes instanceof Uint8Array)||bytes.length<5)throw Error('This file is not a PDF.');\n    if(bytes.length>MAX_BYTES)throw Error('This file is over the 50 MB limit.');"],
  ["throw Error('File does not have a PDF header.')", "throw Error('This file is not a PDF.')"],
];
