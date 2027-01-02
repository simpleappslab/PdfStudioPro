// Runs before anything is drawn, so the page never starts in the wrong colours. settings.mjs takes over from here.
try {
  const saved = JSON.parse(localStorage.getItem('pdfstudio.theme'));
  const themes = ['light', 'dark', 'contrast', 'paper', 'ocean'];
  const theme = themes.includes(saved) ? saved : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  const dark = theme === 'dark' || theme === 'contrast';
  document.body.dataset.theme = theme;
  document.body.toggleAttribute('data-dark', dark);
  localStorage.setItem('allnote-pdf-theme', dark ? 'dark' : 'light');
} catch { /* private mode */ }
