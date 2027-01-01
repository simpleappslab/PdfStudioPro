// People come back here after choosing their Google account. The app's own tab finishes the sign in: the code
// is worth nothing without the secret that only that tab holds.
const answer = new URLSearchParams(location.search || location.hash.slice(1));
history.replaceState(null, '', location.pathname);
const code = answer.get('code');
if (code || answer.get('error')) {
  localStorage.setItem('pdfstudio.signin-answer', JSON.stringify(code ? {code} : {problem: answer.get('error')}));
  window.close();
}
