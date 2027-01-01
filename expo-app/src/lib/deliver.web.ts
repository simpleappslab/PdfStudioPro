import {saveToDrive} from './account';
import type {Parcel} from './deliver';
import * as disk from './disk';

export type {Parcel} from './deliver';
export const pdfParcel = (id: string, name: string): Parcel => ({id, name: `${name}.pdf`, type: 'application/pdf', uti: ''});
export const wordParcel = (id: string, name: string): Parcel => ({id, name: `${name}.docx`, type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', uti: ''});
export const textParcel = (id: string, name: string): Parcel => ({id, name: `${name}.txt`, type: 'text/plain', uti: ''});

/** Browsers download the file. */
export async function share({id, name}: Parcel) {
  const link = document.createElement('a');
  link.href = await disk.uriOf(id);
  link.download = name;
  link.click();
}
export async function saveToFolder(parcel: Parcel) { await share(parcel); return true; }
export async function toDrive({id, name, type}: Parcel) { return saveToDrive(name, type, await disk.readBytes(id)); }
