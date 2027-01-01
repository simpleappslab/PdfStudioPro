import {AppState} from 'react-native';

import {pdf} from '@/engine';

import * as disk from './disk';
import type {Doc} from './library';
import {spare} from './spare';

/** Folders that hold files only while something is being made or sent. */
const PASSING = ['photos', 'scan', 'share', 'unlock'];

/** Clears what is left from last time. Call it once, before anything is being made. */
export async function tidy(docs: Doc[]) {
  for (const name of PASSING) await disk.removeFolder(`cache/${name}`);
  const files = (await disk.cached()).map(({id, size}) => {
    const [, doc, name] = id.split('/');
    return {id, doc, name: name ?? '', size};
  });
  for (const {id} of spare(files, docs) as typeof files) await disk.remove(id);
}

/** Gives memory back when the phone is short of it, or the app is not on screen. Open files stay on disk. */
export function watchMemory() {
  const free = () => { pdf.run('rest', {}, true).catch(() => {}); };
  const low = AppState.addEventListener('memoryWarning', free);
  const away = AppState.addEventListener('change', state => { if (state === 'background') free(); });
  return () => { low.remove(); away.remove(); };
}
