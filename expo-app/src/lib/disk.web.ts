import {fromBase64, toBase64} from '@/engine/bytes';

// The browser build is for trying the app out and for tests. Files live in IndexedDB.
const opened = () => new Promise<IDBDatabase>((resolve, reject) => {
  const request = indexedDB.open('pdf-studio-app', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('files');
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
let database: Promise<IDBDatabase> | null = null;
async function run<T>(mode: IDBTransactionMode, work: (files: IDBObjectStore) => IDBRequest<T>) {
  const db = await (database ??= opened());
  return new Promise<T>((resolve, reject) => {
    const request = work(db.transaction('files', mode).objectStore('files'));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
const urls = new Map<string, string>();
const read = async (id: string) => await run('readonly', files => files.get(id)) as Uint8Array | undefined;
async function write(id: string, bytes: Uint8Array) {
  await run('readwrite', files => files.put(bytes, id));
  urls.delete(id);
}
const types: Record<string, string> = {pdf: 'application/pdf', jpg: 'image/jpeg', txt: 'text/plain', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'};

export async function readBase64(id: string) {
  const bytes = await read(id);
  if (!bytes) throw Error('That file is no longer here.');
  return toBase64(bytes);
}
export async function writeBase64(id: string, base64: string) { await write(id, fromBase64(base64)); }
export async function readBytes(id: string) { return fromBase64(await readBase64(id)); }
export async function readText(id: string) {
  const bytes = await read(id);
  return bytes ? new TextDecoder().decode(bytes) : null;
}
export async function writeText(id: string, text: string) { await write(id, new TextEncoder().encode(text)); }
export async function exists(id: string) { return !!await read(id); }
export async function sizeOf(id: string) { return (await read(id))?.length ?? 0; }
export async function uriOf(id: string) {
  const known = urls.get(id);
  if (known) return known;
  const bytes = await read(id);
  if (!bytes) throw Error('That file is no longer here.');
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], {type: types[id.split('.').at(-1)!]}));
  urls.set(id, url);
  return url;
}
export async function remove(id: string) {
  await run('readwrite', files => files.delete(id));
  urls.delete(id);
}
export async function copy(from: string, to: string) { await write(to, fromBase64(await readBase64(from))); }
export async function importUri(uri: string, id: string) {
  await write(id, new Uint8Array(await (await fetch(uri)).arrayBuffer()));
}
export async function receive(uri: string, folder: string) {
  const id = `${folder}/file.pdf`;
  await importUri(uri, id);
  return {id, name: decodeURIComponent(uri.split('/').at(-1)!)};
}
export async function cached() {
  const keys = (await run('readonly', files => files.getAllKeys())).map(String).filter(key => key.startsWith('cache/'));
  return Promise.all(keys.map(async id => ({id, size: await sizeOf(id)})));
}
export async function removeFolder(id: string) {
  await run('readwrite', files => files.delete(IDBKeyRange.bound(id + '/', id + '0', false, true)));
  for (const key of urls.keys()) if (key.startsWith(id + '/')) urls.delete(key);
}
export async function spaceUsed() {
  let total = 0;
  for (const key of await run('readonly', files => files.getAllKeys())) total += await sizeOf(String(key));
  return total;
}
