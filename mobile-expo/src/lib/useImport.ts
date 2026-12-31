import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { imagesToPdf, mergePdfs, samplePdf } from './pdf';
import { readUri } from './storage';
import { explain, useStore } from './store';

export type Start = 'text' | 'highlight' | 'draw' | 'sign' | 'pages';

// Every way a document gets into the app. One place for loading and error states.
export function useImport() {
  const { add } = useStore();
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(message: string, pick: () => Promise<{ name: string; make: () => Promise<Uint8Array> } | null>, start?: Start) {
    setError(null);
    try {
      const picked = await pick();
      if (!picked) return;
      setBusy(message);
      const id = await add(picked.name, await picked.make());
      router.push({ pathname: '/document/[id]', params: start ? { id, start } : { id } });
    } catch (problem) {
      setError(explain(problem));
    } finally {
      setBusy(null);
    }
  }

  const open = (start?: Start) => run('Opening your PDF', async () => {
    const result = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
    if (result.canceled) return null;
    const [file] = result.assets;
    return { name: file.name, make: () => readUri(file.uri) };
  }, start);

  const merge = () => run('Merging your PDFs', async () => {
    const result = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', multiple: true, copyToCacheDirectory: true });
    if (result.canceled) return null;
    if (result.assets.length < 2) { setError('Choose two or more PDFs to merge.'); return null; }
    return { name: 'Merged document', make: async () => mergePdfs(await Promise.all(result.assets.map(file => readUri(file.uri)))) };
  });

  const photos = () => run('Making your PDF', async () => {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, quality: 0.85 });
    if (result.canceled) return null;
    return { name: 'Photos', make: async () => imagesToPdf(await Promise.all(result.assets.map(file => readUri(file.uri)))) };
  });

  const scan = () => run('Making your PDF', async () => {
    const allowed = await ImagePicker.requestCameraPermissionsAsync();
    if (!allowed.granted) { setError('To scan, allow camera access for PDF Studio Pro in your phone settings.'); return null; }
    const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.85 });
    if (result.canceled) return null;
    return { name: 'Scan', make: async () => imagesToPdf([await readUri(result.assets[0].uri)]) };
  });

  const sample = () => run('Opening the sample', async () => ({ name: 'Rental agreement', make: samplePdf }));

  return { busy, error, setError, open, merge, photos, scan, sample };
}
