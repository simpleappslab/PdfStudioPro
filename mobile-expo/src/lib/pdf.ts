import { File } from 'expo-file-system';
import { PDFDocument } from 'pdf-lib';

export type PdfInfo = {
  name: string;
  pages: number;
  sizeBytes: number;
};

// Reads the file on the device only. Nothing is uploaded.
export async function readPdfInfo(uri: string, name: string): Promise<PdfInfo> {
  const file = new File(uri);
  const bytes = await file.arrayBuffer();
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: false });
  return { name, pages: doc.getPageCount(), sizeBytes: bytes.byteLength };
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
