import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import type { DocEntry } from './store';

// Phone storage: the app's own folder. Nothing is uploaded.
const folder = () => {
  const dir = new Directory(Paths.document, 'pdfs');
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
};
const put = (file: File, data: Uint8Array | string) => {
  if (!file.exists) file.create();
  file.write(data);
};

export async function readIndex(): Promise<DocEntry[]> {
  const file = new File(folder(), 'index.json');
  if (!file.exists) return [];
  try { return JSON.parse(await file.text()) as DocEntry[]; } catch { return []; }
}
export async function writeIndex(entries: DocEntry[]) { put(new File(folder(), 'index.json'), JSON.stringify(entries)); }
export async function readDoc(id: string) { return new Uint8Array(await new File(folder(), `${id}.pdf`).arrayBuffer()); }
export async function writeDoc(id: string, bytes: Uint8Array) { put(new File(folder(), `${id}.pdf`), bytes); }
export async function removeDoc(id: string) {
  const file = new File(folder(), `${id}.pdf`);
  if (file.exists) file.delete();
}
export async function readUri(uri: string) { return new Uint8Array(await new File(uri).arrayBuffer()); }

export async function shareDoc(name: string, bytes: Uint8Array): Promise<string | null> {
  const file = new File(Paths.cache, `${name.replace(/[^\p{L}\p{N} ._-]/gu, '') || 'document'}.pdf`);
  put(file, bytes);
  await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' });
  return null;
}
