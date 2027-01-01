// Google's own file chooser, in a window of its own. It gives the app access to the one PDF the person picks.
// The pass arrives through this browser's storage from drive.mjs or drive-page.mjs, and is removed at once.
import {siteConfig} from './cloud.mjs';

const PICK = 'pdfstudio.drive-pick';
const say = (title, text) => {
  document.getElementById('drive-title').textContent = title;
  document.getElementById('drive-text').textContent = text;
};

function finish(result) {
  localStorage.setItem('pdfstudio.drive-answer', JSON.stringify({token: pass.token, seconds: pass.seconds, ...result}));
  say(result.file ? 'Opening your PDF' : 'No PDF was chosen', 'You can close this window and go back to Pagebrisk.');
  window.close();
}

let pass = null;
try {
  pass = JSON.parse(localStorage.getItem(PICK));
  localStorage.removeItem(PICK);
} catch { /* storage unavailable */ }

function show({googleClientId, googleApiKey}) {
  const {picker} = google;
  const view = new picker.DocsView(picker.ViewId.DOCS).setMimeTypes('application/pdf').setMode(picker.DocsViewMode.LIST);
  new picker.PickerBuilder()
    .addView(view)
    .setTitle('Choose a PDF')
    .setOAuthToken(pass.token)
    .setDeveloperKey(googleApiKey)
    // The project number, which every client id starts with. Without it the app may not read the chosen file.
    .setAppId(googleClientId.split('-')[0])
    .setOrigin(location.origin)
    .setSize(innerWidth, innerHeight)
    .setCallback(answer => {
      if (answer.action === picker.Action.PICKED) finish({file: {id: answer.docs[0].id, name: answer.docs[0].name}});
      else if (answer.action === picker.Action.CANCEL) finish({problem: 'cancelled'});
    })
    .build()
    .setVisible(true);
}

if (!pass?.token) say('This page has already been used', 'Go back to Pagebrisk and choose Open from Google Drive again.');
else {
  const failed = () => finish({problem: 'chooser'});
  const config = await siteConfig;
  const script = document.createElement('script');
  script.src = 'https://apis.google.com/js/api.js';
  script.onerror = failed;
  script.onload = () => gapi.load('picker', {callback: () => show(config), onerror: failed, timeout: 20000, ontimeout: failed});
  document.head.append(script);
}
