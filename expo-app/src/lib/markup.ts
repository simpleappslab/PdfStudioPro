import {useCallback, useEffect, useRef, useState} from 'react';

import {pdf} from '@/engine';
import type {PageInfo, PageObject} from '@/engine/types';

import {noteChange} from './history';
import {fileId, getDoc, updateDoc, type Doc} from './library';

/** Page sizes, read once per version of the file. */
export function usePages(doc: Doc | undefined) {
  const [state, setState] = useState<{pages?: PageInfo[]; error?: string}>({});
  const id = doc?.id, rev = doc?.rev;
  useEffect(() => {
    if (!id) return;
    let live = true;
    pdf.run('info', {id: fileId(id)}).then(({pages}) => { if (live) setState({pages}); }, error => { if (live) setState({error: error.message}); });
    return () => { live = false; };
  }, [id, rev]);
  return state;
}

const nouns: Partial<Record<PageObject['kind'], string>> = {highlight: 'Highlights', ink: 'Drawing', text: 'Text'};
/** What the list of changes calls a change to the marks on a page. */
function describe(before: PageObject[], after: PageObject[], page: number) {
  const known = new Set(before.map(object => object.id));
  const kinds = new Set(after.filter(object => !known.has(object.id)).map(object => object.kind));
  const what = kinds.size ? kinds.size === 1 && nouns[[...kinds][0]] || 'Marks' : after.length < before.length ? 'Marks removed' : 'Marks changed';
  return [`${what} on page ${page + 1}`, {page, adds: kinds.size > 0}] as const;
}

/** The marks on every page. Changes show at once and are written to the PDF a moment later. */
export function useMarkup(doc: Doc | undefined, onError: (error: unknown) => void) {
  const id = doc?.id, rev = doc?.rev, locked = doc?.locked;
  const [objects, setObjects] = useState<PageObject[][]>([]);
  const [saved, setSaved] = useState(true);
  const [undoable, setUndoable] = useState(0);
  const latest = useRef(objects);
  /** The marks as they are in the file. */
  const stored = useRef(objects);
  const history = useRef<{page: number; before: PageObject[]}[]>([]);
  const waiting = useRef(new Set<number>());
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    if (!id || locked) return;
    let live = true;
    pdf.run('objects', {id: fileId(id)}).then(now => {
      if (!live) return;
      latest.current = stored.current = now;
      history.current = [];
      setObjects(now);
      setUndoable(0);
    }, onError);
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, rev, locked]);

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    const file = getDoc(id ?? '');
    const pages = [...waiting.current];
    waiting.current.clear();
    if (!file || !pages.length) return;
    try {
      for (const page of pages) {
        const sent = latest.current[page];
        const note = await noteChange(file.id, ...describe(stored.current[page] ?? [], sent, page));
        const written = await pdf.run('setObjects', {id: fileId(file.id), page, objects: sent});
        note();
        stored.current = stored.current.map((list, i) => i === page ? written : list);
        // The engine measures text exactly. Take its sizes unless the person has changed things since.
        if (latest.current[page] === sent) {
          latest.current = latest.current.map((list, i) => i === page ? written : list);
          setObjects(latest.current);
        }
      }
      updateDoc(file.id, {marks: (getDoc(file.id)?.marks ?? 0) + 1, at: Date.now()});
      if (!waiting.current.size) setSaved(true);
    } catch (error) { onError(error); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  useEffect(() => () => { flush(); }, [flush]);

  const put = useCallback((page: number, next: PageObject[]) => {
    latest.current = latest.current.map((list, i) => i === page ? next : list);
    setObjects(latest.current);
    setSaved(false);
    waiting.current.add(page);
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 700);
  }, [flush]);
  const change = useCallback((page: number, next: PageObject[]) => {
    history.current.push({page, before: latest.current[page] ?? []});
    setUndoable(history.current.length);
    put(page, next);
  }, [put]);
  const undo = useCallback(() => {
    const last = history.current.pop();
    setUndoable(history.current.length);
    if (last) put(last.page, last.before);
  }, [put]);
  return {objects, change, undo, flush, saved, canUndo: undoable > 0};
}
