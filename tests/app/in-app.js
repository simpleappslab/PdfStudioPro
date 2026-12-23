// Runs inside the installed app, on a real Android or iOS system, after a PDF was opened from outside.
// Resolves with what happened, for tests/app/android.mjs and tests/app/ios.sh to check.
(async () => {
  const until = async (what, ready) => {
    for (let count = 0; count < 300; count++) {
      if (await ready()) return;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw Error('Timed out: ' + what);
  };
  const result = {agent: navigator.userAgent};
  try {
    await until('PDF opened', () => globalThis.PDFStudioBridge?.ready && !PDFStudioBridge.busy);
    await until('page drawn', () => document.querySelector('.page-canvas'));
    result.name = PDFStudioBridge.filename;
    result.pages = PDFStudioBridge.viewer.numPages;
    result.platform = PDFStudioNative.platform;
    const top = document.querySelector('.studio-header').getBoundingClientRect();
    const dock = document.querySelector('.workspace-rail').getBoundingClientRect();
    result.frame = {top: top.top, bottom: innerHeight - dock.bottom, width: innerWidth, overflow: document.documentElement.scrollWidth - innerWidth};
    document.querySelector('[data-op="rotate"]').click();
    await until('page turned', () => PDFStudioBridge.dirty && !PDFStudioBridge.busy);
    document.querySelector('#shell-save').click();
    await until('saved', () => !PDFStudioBridge.dirty && !PDFStudioBridge.busy);
    result.status = document.querySelector('#status').textContent;
    await until('listed on Home', () => /"path":/.test(localStorage.getItem('pdfstudio.recent')));
    result.recent = JSON.parse(localStorage.getItem('pdfstudio.recent'))[0];
    result.ok = true;
  } catch (error) { result.error = String(error?.stack || error); result.status = document.querySelector('#status').textContent; result.busy = globalThis.PDFStudioBridge?.busy; }
  return result;
})()
