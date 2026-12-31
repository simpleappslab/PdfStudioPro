import type { DocEntry } from './store';

// Browser storage: IndexedDB, or memory when the browser refuses it.
const memory = new Map<string, unknown>();
let opening: Promise<IDBDatabase | null> | null = null;
const database = () => (opening ??= new Promise(resolve => {
  try {
    const request = indexedDB.open('pdf-studio-pro', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('files');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  } catch { resolve(null); }
}));

async function get<T>(key: string): Promise<T | undefined> {
  const db = await database();
  if (!db) return memory.get(key) as T | undefined;
  return new Promise((resolve, reject) => {
    const request = db.transaction('files').objectStore('files').get(key);
    request.onsuccess = () => resolve(request.result as T | undefined);
    request.onerror = () => reject(request.error);
  });
}
async function change(key: string, value?: unknown): Promise<void> {
  const db = await database();
  if (!db) { if (value === undefined) memory.delete(key); else memory.set(key, value); return; }
  return new Promise((resolve, reject) => {
    const action = db.transaction('files', 'readwrite');
    if (value === undefined) action.objectStore('files').delete(key); else action.objectStore('files').put(value, key);
    action.oncomplete = () => resolve();
    action.onerror = () => reject(action.error);
  });
}

export async function readIndex() { return (await get<DocEntry[]>('index')) ?? []; }
export async function writeIndex(entries: DocEntry[]) { await change('index', entries); }
export async function readDoc(id: string) {
  const bytes = await get<Uint8Array>(id);
  if (!bytes) throw new Error('missing');
  return bytes;
}
export async function writeDoc(id: string, bytes: Uint8Array) { await change(id, bytes); }
export async function removeDoc(id: string) { await change(id); }
export async function readUri(uri: string) { return new Uint8Array(await (await fetch(uri)).arrayBuffer()); }

export async function shareDoc(name: string, bytes: Uint8Array): Promise<string | null> {
  // The hosted preview runs in a frame that blocks downloads, so say so instead of failing silently.
  if (process.env.EXPO_PUBLIC_PREVIEW) return 'Sharing works in the installed app, not in this preview';
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }));
  link.download = `${name}.pdf`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  return null;
}
