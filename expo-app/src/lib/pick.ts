import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import {router} from 'expo-router';

import {pdf} from '@/engine';

import * as disk from './disk';
import {addFromUri, newId, type Doc, type Shot} from './library';
import {createStore} from './store';

/** Asks for PDFs from the phone, iCloud Drive or any app the Files app shows. */
export async function pickPdfs(multiple = false): Promise<Doc[]> {
  const picked = await DocumentPicker.getDocumentAsync({type: 'application/pdf', multiple, copyToCacheDirectory: true});
  const docs: Doc[] = [];
  for (const file of picked.assets ?? []) {
    const doc = await addFromUri(file.uri, file.name);
    if (doc) docs.push(doc);
  }
  return docs;
}

/** Pages waiting in the scanner. They stay here until they are made into a PDF. */
export const shots = createStore<Shot[]>([]);

export async function addPhoto(uri: string, trim: boolean) {
  const photo = `cache/photos/${newId()}.jpg`;
  await disk.importUri(uri, photo);
  const {width, height, corners} = await pdf.run('findPage', {id: photo});
  const whole = [{x: 0, y: 0}, {x: width, y: 0}, {x: width, y: height}, {x: 0, y: height}];
  shots.set(now => [...now, {photo, width, height, corners: trim && corners || whole, filter: trim ? 'auto' : 'original'}]);
  return !!corners;
}

/** Photos to PDF: pick, then check the pages before the file is made. */
export async function pickPhotos(trim = false) {
  const picked = await ImagePicker.launchImageLibraryAsync({mediaTypes: ['images'], allowsMultipleSelection: true, orderedSelection: true, quality: 1,
    preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible});
  if (picked.canceled) return false;
  for (const photo of picked.assets) await addPhoto(photo.uri, trim);
  router.push('/review');
  return true;
}
