import {Directory, File, Paths} from 'expo-file-system';

/** Files are named by id, such as `docs/ab12.pdf`. Ids under `cache/` may be cleared by the phone. */
const fileOf = (id: string) => {
  const file = new File(id.startsWith('cache/') ? Paths.cache : Paths.document, 'pdf-studio', id);
  const folder = file.parentDirectory;
  if (!folder.exists) folder.create({intermediates: true, idempotent: true});
  return file;
};

export async function readBase64(id: string) { return fileOf(id).base64(); }
export async function writeBase64(id: string, base64: string) { await fileOf(id).write(base64, {encoding: 'base64'}); }
export async function readBytes(id: string) { return fileOf(id).bytes(); }
export async function readText(id: string) {
  const file = fileOf(id);
  return file.exists ? file.text() : null;
}
export async function writeText(id: string, text: string) { await fileOf(id).write(text); }
export async function exists(id: string) { return fileOf(id).exists; }
export async function sizeOf(id: string) { return fileOf(id).size ?? 0; }
export async function uriOf(id: string) { return fileOf(id).uri; }
export async function remove(id: string) {
  const file = fileOf(id);
  if (file.exists) file.delete();
}
export async function copy(from: string, to: string) {
  await remove(to);
  await fileOf(from).copy(fileOf(to));
}
/** Copies a file the person picked, or a photo they took, into the app. */
export async function importUri(uri: string, id: string) {
  await remove(id);
  await new File(uri).copy(fileOf(id));
}
/** Takes in a file another app handed over, with the name it has there. */
export async function receive(uri: string, folder: string) {
  const place = new Directory(Paths.cache, 'pdf-studio', folder);
  place.create({intermediates: true, idempotent: true});
  await new File(uri).copy(place);
  const [file] = place.list();
  const name = decodeURIComponent(file.name);
  // iOS puts such files in the app's Inbox folder and leaves them there.
  if (/\/Inbox\//.test(uri)) new File(uri).delete();
  const id = `${folder}/file.pdf`;
  if (name !== 'file.pdf') await (file as File).copy(fileOf(id));
  return {id, name};
}
/** Every file in the cache, by id. */
export async function cached() {
  const root = new Directory(Paths.cache, 'pdf-studio', 'cache');
  if (!root.exists) return [];
  return root.list().flatMap(folder => folder instanceof Directory
    ? folder.list().flatMap(file => file instanceof File ? [{id: `cache/${folder.name}/${file.name}`, size: file.size ?? 0}] : []) : []);
}
export async function removeFolder(id: string) {
  const folder = new Directory(id.startsWith('cache/') ? Paths.cache : Paths.document, 'pdf-studio', id);
  if (folder.exists) folder.delete();
}
export async function spaceUsed() {
  const folder = new Directory(Paths.document, 'pdf-studio');
  return folder.exists ? folder.size ?? 0 : 0;
}
