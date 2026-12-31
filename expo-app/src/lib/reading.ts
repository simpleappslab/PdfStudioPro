import {ocr, pdf} from '@/engine';
import type {OcrLanguage, OcrPage} from '@/engine/types';
import {textFromWords} from '@/engine/words';

import * as disk from './disk';
import {edit, fileId, getDoc, textId, type Doc} from './library';
import {getSettings} from './settings';
import {createStore} from './store';

/** The text of each page, kept so it can be copied, shared and searched without opening the PDF. */
export type SavedText = {rev: number; pages: string[]; language?: OcrLanguage};
type Reading = {id: string; done: number; total: number};

const store = createStore<Reading[]>([]);
export const useReading = (id: string) => store.useValue().find(job => job.id === id);
let line: Promise<unknown> = Promise.resolve();

export async function savedText(doc: Doc): Promise<SavedText | null> {
  try {
    const saved: SavedText = JSON.parse(await disk.readText(textId(doc.id)) || 'null');
    return saved?.rev === doc.rev ? saved : null;
  } catch { return null; }
}

/** The text already in a PDF, or null when every page is only a picture. */
export async function textOf(doc: Doc): Promise<SavedText | null> {
  const saved = await savedText(doc);
  if (saved) return saved;
  const pages = await pdf.run('text', {id: fileId(doc.id)});
  if (!pages.some(Boolean)) return null;
  const text = {rev: doc.rev, pages};
  await disk.writeText(textId(doc.id), JSON.stringify(text));
  return text;
}

/** Reads the pages that are pictures and adds their words to the PDF. Runs on the phone. */
export function readPages(id: string, language = getSettings().language): Promise<SavedText> {
  if (store.get().some(job => job.id === id)) return Promise.reject(Error('This PDF is being read already.'));
  const show = (done: number, total: number) => store.set(jobs => jobs.map(job => job.id === id ? {id, done, total} : job));
  store.set(jobs => [...jobs, {id, done: 0, total: getDoc(id)?.pages ?? 1}]);
  const work = line.catch(() => {}).then(async () => {
    const doc = getDoc(id);
    if (!doc) throw Error('That file is no longer here.');
    if (doc.locked) throw Error('This PDF is protected, so its text cannot be added.');
    const file = fileId(id);
    const unread = await pdf.run('unread', {id: file}, true);
    const text = await pdf.run('text', {id: file}, true);
    const found: OcrPage[] = [];
    const total = unread.filter(Boolean).length;
    show(0, total);
    for (const [page, needed] of unread.entries()) {
      if (!needed) continue;
      const image = `cache/${id}/read.jpg`;
      await pdf.run('render', {id: file, page, width: 2000, out: image, base: true});
      const words = await ocr('read', {image, language});
      found.push({page, words});
      text[page] = textFromWords(words);
      if (!getDoc(id)) throw Error('That file was deleted.');
      show(found.length, total);
    }
    await disk.remove(`cache/${id}/read.jpg`);
    if (found.some(page => page.words.length)) {
      if (getDoc(id)!.rev !== doc.rev) throw Error('The pages changed while they were being read. Try again.');
      await edit(getDoc(id)!, 'Words read from the scan', out => pdf.run('textLayer', {id: out, pages: found, out}));
    }
    const saved: SavedText = {rev: getDoc(id)!.rev, pages: text, language};
    await disk.writeText(textId(id), JSON.stringify(saved));
    return saved;
  }).finally(() => store.set(jobs => jobs.filter(job => job.id !== id)));
  line = work;
  return work;
}
