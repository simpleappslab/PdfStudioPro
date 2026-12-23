// Page arranging without the DOM, so it can be tested in Node.

/** Moves the items that match `isMoved` so that they sit together before position `to` of the old list. */
export function moveItems(items, isMoved, to) {
  const moved = items.filter(isMoved);
  return [...items.slice(0, to).filter(item => !isMoved(item)), ...moved, ...items.slice(to).filter(item => !isMoved(item))];
}

const INHERITED = ['Resources', 'MediaBox', 'CropBox', 'Rotate'];

/**
 * Builds a document from plan entries {source, page, turn}. Source 0 is edited in place, so bookmarks,
 * form fields and metadata survive. With copy, the result is a new file that holds only those pages.
 */
export async function applyPlan(lib, engine, sources, plan, {copy = false} = {}) {
  if (!plan.length) throw Error('Keep at least one page.');
  if (plan.length > 2000) throw Error('That is too many pages for one PDF.');
  const {PDFName, degrees} = lib;
  const doc = copy ? await lib.PDFDocument.create() : await engine.open(sources[0]);
  const own = copy ? [] : doc.getPages().slice();
  const placed = new Array(plan.length);
  const used = new Set();
  const wanted = new Map();
  plan.forEach((item, index) => {
    if (!copy && item.source === 0 && !used.has(item.page)) { used.add(item.page); placed[index] = own[item.page]; }
    else wanted.set(item.source, [...wanted.get(item.source) || [], index]);
  });
  for (const [source, indexes] of wanted) {
    const from = await engine.open(sources[source]);
    // One copy call for each repeat: copying the same page twice in a call returns the same page.
    const rounds = [];
    for (const index of indexes) {
      let round = rounds.find(list => !list.some(other => plan[other].page === plan[index].page));
      if (!round) rounds.push(round = []);
      round.push(index);
    }
    for (const round of rounds) (await doc.copyPages(from, round.map(index => plan[index].page))).forEach((page, i) => { placed[round[i]] = page; });
  }
  if (!copy) {
    const unchanged = own.length === plan.length && placed.every((page, index) => page === own[index]);
    if (!unchanged) {
      for (const page of own) {
        for (const key of INHERITED) {
          const value = page.node.getInheritableAttribute(PDFName.of(key));
          if (value !== undefined) page.node.set(PDFName.of(key), value);
        }
      }
      for (let index = own.length - 1; index >= 0; index--) doc.removePage(index);
      for (const page of placed) doc.addPage(page);
      const lost = own.filter(page => !placed.includes(page));
      dropLostFields(lib, doc, lost);
      // Bookmarks and links can still point at a deleted page, so empty it as well as dropping what nothing uses.
      for (const page of lost) for (const key of page.node.keys()) if (!['Type', 'MediaBox'].includes(key.decodeText())) page.node.delete(key);
      if (lost.length) dropUnused(lib, doc);
    }
  } else for (const page of placed) doc.addPage(page);
  plan.forEach((item, index) => {
    if (item.turn % 360) placed[index].setRotation(degrees(((placed[index].getRotation().angle + item.turn) % 360 + 360) % 360));
  });
  return doc.save({updateFieldAppearances: false, objectsPerTick: 400});
}

/** Form fields whose only boxes were on deleted pages must not stay behind in the form. */
function dropLostFields(lib, doc, pages) {
  const {PDFName, PDFArray, PDFDict} = lib;
  const gone = new Set();
  for (const page of pages) {
    const annots = page.node.Annots();
    for (let i = 0; annots && i < annots.size(); i++) gone.add(annots.get(i));
  }
  const fields = doc.catalog.lookup(PDFName.of('AcroForm'))?.lookup?.(PDFName.of('Fields'));
  if (!gone.size || !(fields instanceof PDFArray)) return;
  const prune = list => {
    for (let i = list.size() - 1; i >= 0; i--) {
      const kids = list.lookup(i) instanceof PDFDict ? list.lookup(i).lookup(PDFName.of('Kids')) : null;
      if (kids instanceof PDFArray) prune(kids);
      if (gone.has(list.get(i)) || kids instanceof PDFArray && !kids.size()) list.remove(i);
    }
  };
  prune(fields);
}

/** pdf-lib writes every object it has loaded, so content that nothing refers to any more must be removed. */
function dropUnused(lib, doc) {
  const {PDFRef, PDFDict, PDFArray, PDFStream} = lib;
  const {context} = doc;
  const seen = new Set();
  const queue = Object.values(context.trailerInfo);
  while (queue.length) {
    const item = queue.pop();
    if (item instanceof PDFRef) {
      if (seen.has(item)) continue;
      seen.add(item);
      const target = context.lookup(item);
      if (target) queue.push(target);
    } else if (item instanceof PDFStream) queue.push(item.dict);
    else if (item instanceof PDFDict) queue.push(...item.values());
    else if (item instanceof PDFArray) queue.push(...item.asArray());
  }
  for (const [ref] of context.enumerateIndirectObjects()) if (!seen.has(ref)) context.delete(ref);
}
