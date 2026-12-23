// Apply the saved theme before the engine paints, so there is no flash of the wrong colours.
try {
  const saved = JSON.parse(localStorage.getItem('pdfstudio.theme'));
  const themes = ['light', 'dark', 'contrast', 'paper', 'ocean'];
  const theme = themes.includes(saved) ? saved : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.body.dataset.theme = theme;
  localStorage.setItem('allnote-pdf-theme', theme === 'dark' || theme === 'contrast' ? 'dark' : 'light');
} catch { /* private mode */ }

const app = document.querySelector('#pdf-app');
const open = document.querySelector('#open');
const pages = document.querySelector('#mobile-pages');
const tools = document.querySelector('#mobile-tools');
const pageToggle = document.querySelector('#toggle-pages');
const sidebar = document.querySelector('#page-sidebar');
const search = document.querySelector('#search');
const searchToggle = document.querySelector('#workspace-search');
const loading = document.querySelector('#workspace-loading');
const empty = document.querySelector('#empty');
const error = document.querySelector('#workspace-error');
const compact = matchMedia('(max-width: 900px)');

for (const id of ['empty-open', 'workspace-retry']) {
  document.getElementById(id).addEventListener('click', () => open.click());
}

const rail = document.querySelector('.workspace-rail');
const fileActions = document.querySelector('.file-actions');
const saveAs = fileActions.querySelector('[data-op="save-as"]');

function positionFileActions() {
  const focused = [open, saveAs].includes(document.activeElement) ? document.activeElement : null;
  if (compact.matches) {
    rail.prepend(open);
    rail.append(saveAs);
  } else {
    fileActions.append(open, saveAs);
  }
  fileActions.hidden = compact.matches;
  focused?.focus({ preventScroll: true });
}
positionFileActions();
compact.addEventListener('change', positionFileActions);

function showSearch(show) {
  app.toggleAttribute('data-search', show);
  searchToggle.setAttribute('aria-pressed', String(show));
}

searchToggle.addEventListener('click', () => {
  const opening = !compact.matches || !app.hasAttribute('data-search');
  const panel = app.dataset.panel;
  if (panel) (panel === 'pages' ? pages : tools).click();
  showSearch(opening);
  if (opening) search.focus();
});

function syncDesktopPanels() {
  if (compact.matches) return;
  pages.setAttribute('aria-expanded', String(!sidebar.hasAttribute('data-collapsed')));
  tools.setAttribute('aria-expanded', String(!app.hasAttribute('data-tools-hidden')));
}

for (const button of [pages, tools]) {
  button.addEventListener('click', event => {
    if (compact.matches) {
      showSearch(false);
      return;
    }
    event.stopImmediatePropagation();
    if (button === pages) pageToggle.click();
    else app.toggleAttribute('data-tools-hidden');
    syncDesktopPanels();
  }, { capture: true });
}
new MutationObserver(syncDesktopPanels).observe(sidebar, { attributes: true, attributeFilter: ['data-collapsed'] });
compact.addEventListener('change', () => queueMicrotask(() => {
  showSearch(false);
  syncDesktopPanels();
}));
window.addEventListener('load', syncDesktopPanels, { once: true });

for (const handle of document.querySelectorAll('.sheet-handle')) {
  const button = handle.closest('aside') === sidebar ? pages : tools;
  let start;
  handle.addEventListener('click', () => {
    if (button.getAttribute('aria-expanded') === 'true') button.click();
    button.focus();
  });
  handle.addEventListener('pointerdown', event => {
    start = event.clientY;
    handle.setPointerCapture(event.pointerId);
  });
  handle.addEventListener('pointerup', event => {
    if (start !== undefined && event.clientY - start > 42) handle.click();
    start = undefined;
  });
  handle.addEventListener('pointercancel', () => { start = undefined; });
}

let timer;
app.addEventListener('pdf-operation', ({ detail }) => {
  if (detail.active) {
    error.hidden = true;
    app.removeAttribute('data-error');
    timer = setTimeout(() => {
      if (empty.hidden) return;
      app.setAttribute('data-loading', '');
      loading.hidden = false;
    }, 180);
  } else {
    clearTimeout(timer);
    app.removeAttribute('data-loading');
    loading.hidden = true;
  }
  if (detail.error) {
    app.setAttribute('data-error', '');
    error.querySelector('span').textContent = detail.error;
    document.querySelector('#workspace-retry').hidden = empty.hidden;
    error.hidden = false;
  }
});

document.querySelector('#workspace-dismiss').addEventListener('click', () => {
  error.hidden = true;
});
