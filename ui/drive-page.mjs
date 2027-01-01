// Google sends people back here after they allow, or refuse, access to their Drive.
const answer = new URLSearchParams(location.hash.slice(1) || location.search);
history.replaceState(null, '', location.pathname);
const asked = localStorage.getItem('pdfstudio.drive-asked');
// Only an answer to a question this browser just asked counts.
if (asked && answer.get('state') === asked) {
  localStorage.removeItem('pdfstudio.drive-asked');
  const allowed = (answer.get('scope') || '').split(' ').includes('https://www.googleapis.com/auth/drive.file');
  const token = allowed ? answer.get('access_token') : null;
  const seconds = Number(answer.get('expires_in')) || 3600;
  if (token && asked.startsWith('open-')) {
    localStorage.setItem('pdfstudio.drive-pick', JSON.stringify({token, seconds}));
    location.replace('drive-pick.html');
  } else {
    localStorage.setItem('pdfstudio.drive-answer', JSON.stringify(token
      ? {token, seconds}
      : {problem: answer.get('error') || (answer.get('access_token') ? 'scope' : 'failed')}));
    document.getElementById('drive-title').textContent = token ? 'Google Drive is connected' : 'Google Drive is not connected';
    window.close();
  }
} else {
  document.getElementById('drive-title').textContent = 'This link has already been used';
  document.getElementById('drive-text').textContent = 'Go back to your PDF and try Google Drive again.';
}
