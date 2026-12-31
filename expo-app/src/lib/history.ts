import {pdf} from '@/engine';

import * as disk from './disk';
import {fileId, getDoc, newId, refresh, updateDoc, type Doc, type Step} from './library';
import {getSettings} from './settings';

const LIMIT = 20, ROOM = 150e6;
/** Marks made close together count as one change. */
const TOGETHER = 2 * 60_000;
const folder = (id: string) => `history/${id}`;
const copyId = (doc: string, step: string) => `${folder(doc)}/${step}.pdf`;
export const stepsOf = (doc: Doc): {steps: Step[]; now: number} => ({steps: doc.steps ?? [{id: 'start', name: 'As it was added', at: doc.added ?? doc.at, size: doc.size}], now: doc.step ?? 0});

/** Keeps the file as it is now, if this version of it is not kept already. */
async function keep(doc: Doc, step: Step) {
  const copy = copyId(doc.id, step.id);
  if (!await disk.exists(copy)) await disk.copy(fileId(doc.id), copy);
}

/**
 * Keeps the file as it is just before a change. Call what it returns once the change is made, to put it on the list.
 * Marks of one kind made on a page in a short time are one step. `adds` is false for moving or removing them.
 */
export async function noteChange(id: string, name: string, marks?: {page: number; adds: boolean}) {
  const doc = getDoc(id);
  if (!doc || !getSettings().keepOriginal) return () => {};
  const {steps, now} = stepsOf(doc);
  const last = steps[now], at = Date.now();
  if (marks && last.marks === marks.page && (last.name === name || !marks.adds) && now === steps.length - 1 && at - last.at < TOGETHER) {
    return () => updateDoc(id, {steps: [...steps.slice(0, now), {...last, at}]});
  }
  await keep(doc, last);
  const size = await disk.sizeOf(fileId(id));
  return () => {
    // A new change after going back replaces the changes that came after that point.
    const kept = [...steps.slice(0, now), {...last, size}], dropped = steps.slice(now + 1);
    const room = () => kept.reduce((sum, step) => sum + step.size, 0);
    // The first version and the one just before this change always stay.
    while (kept.length > 2 && (kept.length >= LIMIT || room() > ROOM)) dropped.push(...kept.splice(1, 1));
    updateDoc(id, {steps: [...kept, {id: newId(), name, at, size: 0, marks: marks?.page}], step: kept.length});
    dropped.forEach(step => disk.remove(copyId(id, step.id)).catch(() => {}));
  };
}

/** Goes to an earlier step, or forward again. */
export async function goToStep(id: string, index: number) {
  const doc = getDoc(id)!;
  const {steps, now} = stepsOf(doc);
  if (index === now) return;
  await keep(doc, steps[now]);
  // The engine keeps open files in memory, so the older version goes back through it.
  await pdf.run('copy', {id: copyId(id, steps[index].id), out: fileId(id)});
  updateDoc(id, {step: index});
  await refresh(id);
}

export const forget = (id: string) => disk.removeFolder(folder(id));
