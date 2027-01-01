import {Directory} from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import {saveToDrive} from './account';
import * as disk from './disk';

/** A finished file on its way out of the app. */
export type Parcel = {id: string; name: string; type: string; uti: string};
export const pdfParcel = (id: string, name: string): Parcel => ({id, name: `${name}.pdf`, type: 'application/pdf', uti: 'com.adobe.pdf'});
export const wordParcel = (id: string, name: string): Parcel => ({id, name: `${name}.docx`, type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', uti: 'org.openxmlformats.wordprocessingml.document'});
export const textParcel = (id: string, name: string): Parcel => ({id, name: `${name}.txt`, type: 'text/plain', uti: 'public.plain-text'});

/** Opens the phone's share sheet, where JioAICloud, Dropbox, OneDrive, WhatsApp and mail appear. */
export async function share({id, name, type, uti}: Parcel) {
  // The other app sees this name, so the file goes out as a copy with its real one.
  await disk.removeFolder('cache/share');
  const out = `cache/share/${name}`;
  await disk.copy(id, out);
  await Sharing.shareAsync(await disk.uriOf(out), {mimeType: type, UTI: uti, dialogTitle: name});
}

/** Lets the person pick a folder, in iCloud Drive or anywhere the Files app reaches. False if they cancel. */
export async function saveToFolder({id, name, type}: Parcel) {
  let folder: Directory;
  try {
    folder = await Directory.pickDirectoryAsync();
  } catch { return false; }
  const taken = new Set(folder.list().map(item => decodeURIComponent(item.name)));
  const dot = name.lastIndexOf('.');
  let free = name;
  for (let n = 2; taken.has(free); n++) free = `${name.slice(0, dot)} ${n}${name.slice(dot)}`;
  await folder.createFile(free, type).write(await disk.readBase64(id), {encoding: 'base64'});
  return true;
}

export async function toDrive({id, name, type}: Parcel) { return saveToDrive(name, type, await disk.readBytes(id)); }
