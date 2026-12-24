// The landing page's few lines of script. It runs before the first paint, so the page opens in the theme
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
    if (!own) return; // The pages for one job have no list of devices.
    own.parentElement.prepend(own);
    document.getElementById('get-link').textContent = {android: 'Get the Android app', iphone: 'Add it to your iPhone', computer: 'Get the app'}[device];
  });
})();
