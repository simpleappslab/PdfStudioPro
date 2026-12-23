// File names for the phone apps. Kept apart from native.js so they can be tested in Node.

/** A name that every phone file system and share target accepts. */
export const fileName = name => String(name ?? '').replace(/[^\p{L}\p{M}\p{N}_. ()-]/gu, '_').replace(/^[. ]+/, '').slice(-120).trim() || 'export.pdf';

/** The name itself, or "name (2).pdf" when something else already uses it. `taken` holds lower-case names. */
export function freeName(name, taken, suffix = '') {
  const [, stem, extension] = /^(.*?)(\.[^.]*)?$/s.exec(name);
  let result = suffix ? stem + ' ' + suffix + (extension || '') : name;
  for (let count = 2; taken.has(result.toLowerCase()); count++) result = stem + ' (' + count + ')' + (extension || '');
  return result;
}

/** The file name in an address the native side made for a received PDF, or '' for any other address. */
export function incomingName(url) {
  const match = /^file:\/\/\/.*\/incoming\/[0-9a-f-]{36}\/([^/?#]+)$/i.exec(url || '');
  if (!match || /(?:^|\/)(?:\.|%2e){2}(?:\/|$)/i.test(url)) return '';
  try { return decodeURIComponent(match[1]).replace(/[/\\]/g, '_'); } catch { return ''; }
}
