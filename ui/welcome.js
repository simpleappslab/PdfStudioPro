// The landing page's script. It runs before the first paint, so the page opens in the theme
// chosen in the app and names the visitor's own device. Everything on the page works without it.
(() => {
  const root = document.documentElement;
  let theme = 'system';
  try { theme = JSON.parse(localStorage.getItem('pdfstudio.theme')) || theme; } catch { /* private mode */ }
  if (['light', 'dark', 'contrast', 'paper', 'ocean'].includes(theme)) root.dataset.theme = theme;
  const agent = navigator.userAgent;
  // An iPad calls itself a Mac, but only an iPad has a touch screen.
  const device = /Android/.test(agent) ? 'android' : /iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1) ? 'iphone' : 'computer';
  addEventListener('DOMContentLoaded', () => {
    const own = document.getElementById('get-' + device);
    if (own) { // Only the front page lists the devices.
      own.parentElement.prepend(own);
      document.getElementById('get-link').textContent = {android: 'Get the Android app', iphone: 'Add it to your iPhone', computer: 'Get the app'}[device];
    }
    if (document.querySelector('[data-choose]')) chooseHere();
  });

  // Files chosen or dropped here open in the editor. They wait in this browser's own storage while the editor
  // loads, and home.mjs takes them out again. Without script, the buttons are plain links to the editor.
  const ARRIVALS = 'pdfstudio-arrivals';
  const keep = files => new Promise((resolve, reject) => {
    const request = indexedDB.open(ARRIVALS, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('files');
    request.onerror = () => reject(request.error);
    request.onsuccess = async () => {
      const db = request.result;
      try {
        // Bytes rather than the File itself: private Safari windows refuse to store a File.
        const list = await Promise.all(files.map(async file => ({name: file.name, type: file.type || 'application/pdf', bytes: await file.arrayBuffer()})));
        const transaction = db.transaction('files', 'readwrite');
        transaction.objectStore('files').put(list, 'files');
        transaction.oncomplete = () => { db.close(); resolve(); };
        transaction.onerror = transaction.onabort = () => { db.close(); reject(transaction.error); };
      } catch (error) { db.close(); reject(error); }
    };
  });

  function chooseHere() {
    const buttons = [...document.querySelectorAll('[data-choose]')];
    const note = document.getElementById('choose-note');
    const label = buttons[0].textContent;
    // A page for one job names its tool. Two of them take several files, and one takes photos.
    const tool = buttons[0].dataset.tool || '', photos = tool === 'images', several = photos || tool === 'merge';
    const fits = file => photos ? /^image\/(png|jpeg)$/.test(file.type) : file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    let busy = false;
    const show = opening => {
      busy = opening;
      for (const button of buttons) {
        button.textContent = opening ? 'Opening…' : label;
        button.setAttribute('aria-disabled', String(opening));
      }
    };
    const say = (...parts) => {
      note.replaceChildren(...parts);
      note.scrollIntoView({block: 'nearest'});
    };
    const link = (href, text) => Object.assign(document.createElement('a'), {href, textContent: text});
    async function openFile(files) {
      if (busy || !files.length) return;
      const chosen = files.filter(fits).slice(0, several ? 50 : 1);
      if (photos && !chosen.length) { say('Choose JPG or PNG photos.'); return; }
      if (several && chosen.length < files.length) { say(files.length > 50 ? 'That is more than 50 files. Choose fewer.' : photos ? 'Only JPG and PNG photos work here. Leave the others out.' : 'Only PDFs can be merged. Leave the others out.'); return; }
      if (tool === 'merge' && chosen.length < 2) { say('Choose two or more PDFs together.'); return; }
      if (!chosen.length) {
        if (files.some(item => item.type.startsWith('image/'))) say('That is a picture. ', link('jpg-to-pdf', 'Turn photos into a PDF'), ' instead.');
        else say('That file is not a PDF. Choose one that ends in .pdf.');
        return;
      }
      note.replaceChildren();
      show(true);
      try {
        await keep(chosen);
        location.href = 'app.html#file' + (tool && '=' + tool);
      } catch {
        show(false);
        say('Your browser could not pass the file on. ', link(buttons[0].getAttribute('href'), 'Open the editor'), ' and choose it there.');
      }
    }

    const input = Object.assign(document.createElement('input'), {type: 'file', accept: photos ? 'image/png,image/jpeg' : '.pdf,application/pdf', multiple: several, hidden: true});
    input.addEventListener('change', () => { void openFile([...input.files]); input.value = ''; });
    document.body.append(input);
    for (const button of buttons) {
      button.setAttribute('role', 'button');
      button.addEventListener('click', event => { event.preventDefault(); if (!busy) input.click(); });
      button.addEventListener('keydown', event => { if (event.key === ' ') { event.preventDefault(); button.click(); } });
    }
    const carriesFile = event => [...event.dataTransfer.types].includes('Files');
    addEventListener('dragover', event => {
      if (!carriesFile(event)) return;
      event.preventDefault();
      root.toggleAttribute('data-drop', true);
    });
    addEventListener('dragleave', event => { if (!event.relatedTarget) root.removeAttribute('data-drop'); });
    addEventListener('drop', event => {
      if (!carriesFile(event)) return;
      event.preventDefault();
      root.removeAttribute('data-drop');
      void openFile([...event.dataTransfer.files]);
    });
    // Back from the editor can bring this page as it was left.
    addEventListener('pageshow', () => show(false));
  }
})();
