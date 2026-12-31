import { ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Point, newId } from './marks';
import { OpenError, PdfError, loadPdf } from './pdf';
import { readIndex, removeDoc, writeDoc, writeIndex } from './storage';

export type DocEntry = { id: string; name: string; pages: number; page: number; size: number; opened: number; thumb?: string; ratio?: number };
export type Signature = { strokes: Point[][]; ratio: number; color: string };

type Store = {
  docs: DocEntry[];
  ready: boolean;
  signature: Signature | null;
  setSignature: (value: Signature) => void;
  add: (name: string, bytes: Uint8Array) => Promise<string>;
  update: (id: string, change: Partial<DocEntry>) => void;
  save: (id: string, bytes: Uint8Array) => Promise<void>;
  remove: (id: string) => Promise<void>;
};

const Context = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [docs, setDocs] = useState<DocEntry[]>([]);
  const [ready, setReady] = useState(false);
  const [signature, setSignature] = useState<Signature | null>(null);
  const current = useRef<DocEntry[]>([]);

  const commit = useCallback((next: DocEntry[]) => {
    current.current = next;
    setDocs(next);
    void writeIndex(next).catch(() => undefined);
  }, []);

  useEffect(() => {
    readIndex().catch(() => []).then(list => {
      current.current = [...current.current, ...list];
      setDocs(current.current);
      setReady(true);
    });
  }, []);

  const value = useMemo<Store>(() => {
    const store: Store = {
    docs, ready, signature, setSignature,
    async add(name, bytes) {
      const pages = (await loadPdf(bytes)).getPageCount();
      const id = newId();
      await writeDoc(id, bytes);
      commit([{ id, name: name.replace(/\.pdf$/i, ''), pages, page: 1, size: bytes.byteLength, opened: Date.now() }, ...current.current]);
      return id;
    },
    update(id, change) {
      if (!current.current.some(doc => doc.id === id)) return;
      commit(current.current.map(doc => (doc.id === id ? { ...doc, ...change } : doc)).sort((a, b) => b.opened - a.opened));
    },
    async save(id, bytes) {
      await writeDoc(id, bytes);
      store.update(id, { size: bytes.byteLength, opened: Date.now() });
    },
    async remove(id) {
      await removeDoc(id);
      commit(current.current.filter(doc => doc.id !== id));
    },
    };
    return store;
  }, [docs, ready, signature, commit]);

  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useStore() {
  const store = useContext(Context);
  if (!store) throw new Error('StoreProvider is missing');
  return store;
}

const messages: Record<OpenError, string> = {
  password: 'This PDF has a password. Remove the password, then open it again.',
  damaged: 'This file could not be opened. It may be damaged or not a PDF.',
  letters: 'Added text can only use English letters and common symbols for now. Change the text, then save again.',
  image: 'That picture could not be used. Choose a JPG or PNG.',
};
export const explain = (error: unknown) => (error instanceof PdfError ? messages[error.reason] : 'Something went wrong. Please try again.');

export function ago(then: number, now = Date.now()) {
  const minutes = Math.round((now - then) / 60000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
  const days = Math.round(hours / 24);
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  return new Date(then).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}
