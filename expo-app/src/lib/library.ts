import {pdf} from '@/engine';
import {LOCKED} from '@/engine/problems';
import type {Corner, ScanFilter} from '@/engine/types';

import * as disk from './disk';
import {forget, noteChange} from './history';
import {askPassword} from './password';
import {getSettings} from './settings';
import {createStore} from './store';

export type Doc = {
  id: string;
  name: string;
  pages: number;
  size: number;
  /** When it was last opened or changed. */
  at: number;
  /** The page to come back to. */
  page: number;
  /** Goes up when pages change, so old pictures of them are not shown. */
  rev: number;
  /** Goes up when marks change, for the small preview. */
  marks: number;
  /** It can be read but not changed, because its owner's password is not known. */
  locked: boolean;
  /** Reading it takes a password too. The file as it came is kept, and that one is shared. */
  sealed?: boolean;
  added?: number;
  steps?: Step[];
  /** The step the file is at now. */
  step?: number;
};
/** `marks` is the page, when the change is marks on a page. */
export type Step = {id: string; name: string; at: number; size: number; marks?: number};
export type Shot = {photo: string; width: number; height: number; corners: Corner[]; filter: ScanFilter};

const FILE = 'library.json';
const store = createStore<{ready: boolean; docs: Doc[]}>({ready: false, docs: []});
export const useLibrary = store.useValue;
export const useDoc = (id: string) => store.useValue().docs.find(doc => doc.id === id);
export const getDoc = (id: string) => store.get().docs.find(doc => doc.id === id);
export const fileId = (id: string) => `docs/${id}.pdf`;
const sealedId = (id: string) => `sealed/${id}.pdf`;
/** The file that leaves the app. A PDF opened only for reading goes out with its password still on. */
export const sharedId = (doc: Doc) => doc.sealed ? sealedId(doc.id) : fileId(doc.id);
export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

let saving = Promise.resolve();
const change = (docs: Doc[]) => {
  store.set({ready: true, docs: docs.sort((a, b) => b.at - a.at)});
  const text = JSON.stringify(docs);
  saving = saving.then(() => disk.writeText(FILE, text)).catch(() => {});
};
export function updateDoc(id: string, values: Partial<Doc>) {
  change(store.get().docs.map(doc => doc.id === id ? {...doc, ...values} : doc));
}

export async function loadLibrary() {
  let docs: Doc[] = [];
  try { docs = JSON.parse(await disk.readText(FILE) || '[]'); } catch { /* start with an empty list */ }
  store.set({ready: true, docs});
  return docs;
}

export const cleanName = (name: string) => name.replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').trim().slice(0, 120) || 'PDF';
const uniqueName = (name: string) => {
  const taken = new Set(store.get().docs.map(doc => doc.name));
  let result = cleanName(name);
  for (let n = 2; taken.has(result); n++) result = `${cleanName(name)} ${n}`;
  return result;
};

/** Adds a file that is already in the app's storage under `id`. Null when it needs a password and none was given. */
async function add(id: string, name: string) {
  const file = fileId(id);
  try {
    let sealed = false;
    const info = await pdf.run('info', {id: file}).catch(async (error: Error) => {
      if (error.message !== LOCKED) throw error;
      const access = await askPassword(cleanName(name), 'open', password => pdf.run('unlock', {id: file, password, out: `cache/unlock/${id}.pdf`}));
      if (access === 'none') return null;
      sealed = access === 'read';
      if (sealed) await disk.copy(file, sealedId(id));
      await pdf.run('copy', {id: `cache/unlock/${id}.pdf`, out: file});
      await disk.removeFolder('cache/unlock');
      return pdf.run('info', {id: file});
    });
    if (!info) { await disk.remove(file); return null; }
    const at = Date.now();
    const doc: Doc = {id, name: uniqueName(name), pages: info.pages.length, size: await disk.sizeOf(file), at, added: at, page: 0, rev: 0, marks: 0, locked: info.locked || sealed, sealed};
    change([doc, ...store.get().docs]);
    return doc;
  } catch (error) {
    await Promise.all([disk.remove(file), disk.remove(sealedId(id))]);
    throw error;
  }
}
export async function addFromUri(uri: string, name: string) {
  const id = newId();
  await disk.importUri(uri, fileId(id));
  return add(id, name);
}
/** Makes a new PDF with an engine job that writes to the file id it is given. */
export async function create(name: string, make: (out: string) => Promise<unknown>) {
  const id = newId();
  await make(fileId(id));
  return (await add(id, name))!;
}

/** Changes a PDF in place with an engine job. `name` is what the list of changes calls it. */
export async function edit(doc: Doc, name: string, work: (file: string) => Promise<unknown>) {
  const note = await noteChange(doc.id, name);
  await work(fileId(doc.id));
  note();
  await refresh(doc.id);
}
export async function refresh(id: string) {
  const now = getDoc(id);
  if (!now) return;
  const {pages} = await pdf.run('info', {id: fileId(id)});
  updateDoc(id, {pages: pages.length, size: await disk.sizeOf(fileId(id)), at: Date.now(), rev: now.rev + 1, page: Math.min(now.page, pages.length - 1)});
}

/** Takes the protection off a PDF that can only be read. False when the person gives up. */
export async function unprotect(doc: Doc) {
  const file = fileId(doc.id);
  const access = await askPassword(doc.name, 'change', password => pdf.run('unlock', {id: sharedId(doc), password, out: `cache/unlock/${doc.id}.pdf`}));
  if (access !== 'all') return false;
  await pdf.run('copy', {id: `cache/unlock/${doc.id}.pdf`, out: file});
  await Promise.all([disk.removeFolder('cache/unlock'), disk.remove(sealedId(doc.id))]);
  updateDoc(doc.id, {locked: false, sealed: false});
  await refresh(doc.id);
  return true;
}
export async function removeDoc(id: string) {
  change(store.get().docs.filter(doc => doc.id !== id));
  await Promise.all([disk.remove(fileId(id)), disk.remove(sealedId(id)), forget(id), disk.remove(textId(id)), disk.removeFolder(`cache/${id}`), disk.removeFolder('cache/share')]);
}
export const textId = (id: string) => `text/${id}.json`;

/** Turns scanned pages or photos into one PDF. */
export async function makeScan(shots: Shot[], name: string) {
  const maxSide = getSettings().scanQuality === 'high' ? 2400 : 1500;
  const images: string[] = [];
  for (const shot of shots) {
    const out = `cache/scan/${newId()}.jpg`;
    await pdf.run('flattenPhoto', {id: shot.photo, corners: shot.corners, filter: shot.filter, maxSide, out});
    images.push(out);
  }
  const doc = await create(name, out => pdf.run('photos', {images, out}));
  await disk.removeFolder('cache/scan');
  return doc;
}
