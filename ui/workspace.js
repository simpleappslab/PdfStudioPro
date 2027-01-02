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

// The page starts with only its frame showing (data-starting), and home.mjs reveals the finished screen.
// If home.mjs never ran, the engine's own start screen is better than an empty page.
addEventListener('load', () => { if (app.dataset.starting === '') app.removeAttribute('data-starting'); }, {once: true});

// A new version downloaded during an earlier visit takes over now, before there is anything to see.
// Links that bring a file or a tool are left alone, because a reload would lose what they brought.
if (navigator.serviceWorker?.controller && !location.hash) {
  void navigator.serviceWorker.getRegistration().then(registration => {
    if (!registration?.waiting || !app.hasAttribute('data-starting')) return;
    app.dataset.starting = 'update';
    navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), {once: true});
    registration.waiting.postMessage('update');
    setTimeout(() => app.removeAttribute('data-starting'), 4000);
  }).catch(() => {});
}

for (const id of ['empty-open', 'workspace-retry']) {
  document.getElementById(id).addEventListener('click', () => open.click());
}

function showSearch(show) {
  app.toggleAttribute('data-search', show);
  searchToggle.setAttribute('aria-pressed', String(show));
}

searchToggle.addEventListener('click', () => {
  const opening = !app.hasAttribute('data-search');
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
  const sheet = handle.closest('aside');
  let start;
  const settle = () => {
    start = undefined;
    sheet.removeAttribute('data-dragging');
    sheet.style.transform = '';
  };
  handle.addEventListener('click', () => {
    if (button.getAttribute('aria-expanded') === 'true') button.click();
    button.focus();
  });
  // The sheet follows the finger, and closes once it is pulled far enough.
  handle.addEventListener('pointerdown', event => {
    start = event.clientY;
    sheet.setAttribute('data-dragging', '');
    handle.setPointerCapture(event.pointerId);
  });
  handle.addEventListener('pointermove', event => {
    if (start !== undefined) sheet.style.transform = 'translateY(' + Math.max(0, event.clientY - start) + 'px)';
  });
  handle.addEventListener('pointerup', event => {
    const close = start !== undefined && event.clientY - start > 60;
    settle();
    if (close) handle.click();
  });
  handle.addEventListener('pointercancel', settle);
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
