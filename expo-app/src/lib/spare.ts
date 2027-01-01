import type {Doc} from './library';

/** Room for page pictures, which save drawing a page again. */
const ROOM = 150e6;

/**
 * Which cached pictures to let go: those of deleted PDFs and of pages that have changed since,
 * then whole PDFs that were opened longest ago, until the rest fits.
 */
export function spare(files: {doc: string; name: string; size: number}[], docs: Pick<Doc, 'id' | 'rev' | 'at'>[], room = ROOM) {
  const known = new Map(docs.map(doc => [doc.id, doc]));
  const current = files.filter(({doc, name}) => known.has(doc) && name.startsWith(`${known.get(doc)!.rev}-`));
  const sizes = new Map<string, number>();
  for (const {doc, size} of current) sizes.set(doc, (sizes.get(doc) ?? 0) + size);
  const kept = new Set<string>();
  let used = 0;
  for (const {id} of [...docs].sort((a, b) => b.at - a.at)) {
    used += sizes.get(id) ?? 0;
    if (used > room && kept.size) break;
    kept.add(id);
  }
  const stay = new Set(current.filter(({doc}) => kept.has(doc)));
  return files.filter(file => !stay.has(file));
}
