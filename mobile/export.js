import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

let pending = Promise.resolve();

export function shareExport(data, name, type, onError) {
  pending = pending.then(async () => {
    const filename = name.replace(/[^\p{L}\p{N}_. -]/gu, '_') || 'export.pdf';
    const blob = new Blob([data], { type });
    const base64 = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(',')[1]);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
    const { uri } = await Filesystem.writeFile({
      path: 'exports/' + crypto.randomUUID() + '/' + filename,
      data: base64,
      directory: Directory.Cache,
      recursive: true,
    });
    await Share.share({ files: [uri], dialogTitle: 'Save or share PDF Studio export' });
  }).catch(error => {
    if (!/cancel/i.test(error?.message ?? '')) onError('Could not share ' + name + '.');
  });
}
