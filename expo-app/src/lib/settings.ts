import type {OcrLanguage, Point} from '@/engine/types';

import {readText, writeText} from './disk';
import {createStore} from './store';

export type ThemeName = 'everyday' | 'dark' | 'contrast';
export type Signature = {id: string; strokes: Point[][]; w: number; h: number};
export type Settings = {
  theme: ThemeName;
  matchPhone: boolean;
  lock: boolean;
  keepOriginal: boolean;
  scanQuality: 'high' | 'small';
  readScans: boolean;
  language: OcrLanguage;
  signatures: Signature[];
};
const FILE = 'settings.json';
const store = createStore<Settings>({theme: 'everyday', matchPhone: false, lock: false, keepOriginal: true, scanQuality: 'high', readScans: true, language: 'eng+hin', signatures: []});

export const useSettings = store.useValue;
export const getSettings = store.get;
export function changeSettings(change: Partial<Settings>) {
  store.set(now => ({...now, ...change}));
  writeText(FILE, JSON.stringify(store.get()));
}
export async function loadSettings() {
  try {
    const saved = await readText(FILE);
    if (saved) store.set(now => ({...now, ...JSON.parse(saved)}));
  } catch { /* A damaged settings file means the defaults, never a crash. */ }
}
