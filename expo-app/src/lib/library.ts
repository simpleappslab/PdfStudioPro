import {pdf} from '@/engine';
import type {PlanItem, ScanFilter, Corner} from '@/engine/types';

import * as disk from './disk';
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
  locked: boolean;
  original?: boolean;
};
export type Shot = {photo: string; width: number; height: number; corners: Corner[]; filter: ScanFilter};

const FILE = 'library.json';
const store = createStore<{ready: boolean; docs: Doc[]}>({ready: false, docs: []});
export const useLibrary = store.useValue;
export const useDoc = (id: string) => store.useValue().docs.find(doc => doc.id === id);
export const getDoc = (id: string) => store.get().docs.find(doc => doc.id === id);
export const fileId = (id: string) => `docs/${id}.pdf`;
const originalId = (id: string) => `originals/${id}.pdf`;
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
}

export const cleanName = (name: string) => name.replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').trim().slice(0, 120) || 'PDF';
const uniqueName = (name: string) => {
  const taken = new Set(store.get().docs.map(doc => doc.name));
  let result = cleanName(name);
  for (let n = 2; taken.has(result); n++) result = `${cleanName(name)} ${n}`;
  return result;
};

/** Adds a file that is already in the app's storage under `id`. */
async function add(id: string, name: string) {
  try {
    const {pages, locked} = await pdf.run('info', {id: fileId(id)});
    const doc: Doc = {id, name: uniqueName(name), pages: pages.length, size: await disk.sizeOf(fileId(id)), at: Date.now(), page: 0, rev: 0, marks: 0, locked};
    change([doc, ...store.get().docs]);
    return doc;
  } catch (error) {
    await disk.remove(fileId(id));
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
  return add(id, name);
}

/** Keeps the untouched file once, before the first change to it. */
export async function keepOriginal(doc: Doc) {
  if (doc.original || !getSettings().keepOriginal) return;
  await disk.copy(fileId(doc.id), originalId(doc.id));
  updateDoc(doc.id, {original: true});
}
/** Changes a PDF in place with an engine job. */
export async function edit(doc: Doc, work: (file: string) => Promise<unknown>) {
  await keepOriginal(doc);
  const file = fileId(doc.id);
  await work(file);
  await refresh(doc.id);
}
async function refresh(id: string) {
  const now = getDoc(id);
  if (!now) return;
  const {pages} = await pdf.run('info', {id: fileId(id)});
  updateDoc(id, {pages: pages.length, size: await disk.sizeOf(fileId(id)), at: Date.now(), rev: now.rev + 1, page: Math.min(now.page, pages.length - 1)});
}
export async function restoreOriginal(doc: Doc) {
  // The engine keeps open files in memory, so the old bytes go back through it.
  const pages = Array.from({length: (await pdf.run('info', {id: originalId(doc.id)})).pages.length}, (_, page): PlanItem => ({source: 0, page, turn: 0}));
  await pdf.run('plan', {sources: [originalId(doc.id)], plan: pages, out: fileId(doc.id)});
  await disk.remove(originalId(doc.id));
  await disk.remove(textId(doc.id));
  updateDoc(doc.id, {original: false});
  await refresh(doc.id);
}
export async function removeDoc(id: string) {
  change(store.get().docs.filter(doc => doc.id !== id));
  await Promise.all([disk.remove(fileId(id)), disk.remove(originalId(id)), disk.remove(textId(id)), disk.removeFolder(`cache/${id}`)]);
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
