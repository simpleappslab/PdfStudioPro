// PDF work, run inside a web view where a canvas and a fast JavaScript engine are available.
import './polyfills';

import plainFontkit from '@pdf-lib/fontkit';
import * as fflate from 'fflate';
import * as pdfLib from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import * as pdfjsWorker from 'pdfjs-dist/legacy/build/pdf.worker.mjs';

import {flattenObjects, pageBox, readObjects, removeObject, writeObject} from '@core/annot-core.mjs';
import {applyPlan} from '@core/organizer-core.mjs';
import {anchor, buildDocx, displaySize, paragraphsFromItems, toPagePoint} from '@core/pro-core.mjs';
import {makeSamplePdf} from '@core/sample-document.mjs';
import {applyFilter, findDocument, flatSize, pageSize, scaleQuad, toGray, warp} from '@core/scan-core.mjs';
import {shapeByScript, textWriter} from '@core/text-font.mjs';

import {fromBase64, toBase64} from './bytes';
import {addInvisibleFont, invisibleWord} from './invisible-font';
import {LOCKED, PROTECTED} from './problems';
import {accessWith, decrypt, encrypt} from './qpdf';
import type {AssetName, Field, HostProps, Ops, PageObject, Quad, TextLine} from './types';

// Running PDF.js on this thread avoids loading a worker from a file address, which web views refuse.
(globalThis as any).pdfjsWorker = pdfjsWorker;

type Files = Pick<HostProps, 'readFile' | 'writeFile' | 'readAsset'>;
type AsyncOps = {[K in keyof Ops]: (args: Parameters<Ops[K]>[0]) => Promise<ReturnType<Ops[K]>>};

/** Marks the invisible words this app added to a page, so they can be replaced. */
const READ = 'PDFStudioRead';
/** The phone app edits everything except pictures, which stay part of the page. */
const editable = (object: any) => object.kind !== 'image';

const fontkit: any = shapeByScript(plainFontkit);

/** The smallest valid font file: a subset with nothing picked holds only the empty glyph. */
const emptyFont = (file: Uint8Array) => new Promise<Uint8Array>((resolve, reject) => {
  const parts: Uint8Array[] = [];
  fontkit.create(file).createSubset().encodeStream()
    .on('data', (part: Uint8Array) => parts.push(new Uint8Array(part)))
    .on('end', () => resolve(new Uint8Array(parts.flatMap(part => [...part]))))
    .on('error', reject);
});

export function createOps({readFile, writeFile, readAsset}: Files): AsyncOps {
  const bytesOf = new Map<string, Promise<Uint8Array>>();
  const sizes = new Map<string, number>();
  const views = new Map<string, Promise<any>>();
  const assets = new Map<AssetName, Promise<Uint8Array>>();

  const asset = (name: AssetName) => {
    let entry = assets.get(name);
    if (!entry) assets.set(name, entry = readAsset(name).then(fromBase64));
    return entry;
  };
  /** Keeps the files used last, as many as fit. One large file is always allowed. */
  const fit = (count = 4, room = 80e6) => {
    const ids = [...bytesOf.keys()].reverse();
    let used = 0;
    ids.forEach((id, i) => {
      used += sizes.get(id) ?? 0;
      if (i && (i >= count || used > room)) { bytesOf.delete(id); sizes.delete(id); }
    });
  };
  const load = (id: string) => {
    let entry = bytesOf.get(id);
    if (!entry) {
      entry = readFile(id).then(fromBase64);
      entry.catch(() => bytesOf.delete(id));
    } else bytesOf.delete(id);
    bytesOf.set(id, entry);
    sizes.set(id, 0);
    entry.then(bytes => { sizes.set(id, bytes.length); fit(); }, () => {});
    fit();
    return entry;
  };
  const drop = (key: string) => {
    const view = views.get(key);
    views.delete(key);
    view?.then(doc => doc.loadingTask.destroy(), () => {});
  };
  /** `marksOnly` keeps the open page pictures, because only marks drawn by the app changed. */
  const save = async (id: string, bytes: Uint8Array, marksOnly = false) => {
    await writeFile(id, toBase64(bytes));
    bytesOf.set(id, Promise.resolve(bytes));
    sizes.set(id, bytes.length);
    fit();
    drop(id);
    if (!marksOnly) drop(id + '#base');
    return bytes.length;
  };
  const edit = async (bytes: Uint8Array) => {
    try {
      return await pdfLib.PDFDocument.load(bytes, {updateMetadata: false});
    } catch (error) {
      throw Error(/encrypt/i.test(String(error)) ? PROTECTED : 'This PDF is damaged and cannot be changed.');
    }
  };

  class Binary {
    async fetch({kind, filename}: {kind: string; filename: string}) {
      if (kind !== 'wasmUrl' || !['jbig2.wasm', 'openjpeg.wasm', 'qcms_bg.wasm'].includes(filename)) throw Error('Not bundled: ' + filename);
      return (await asset(filename as AssetName)).slice();
    }
  }
  /** `base` leaves out the marks the app draws itself, so a page is not redrawn after each change. */
  const view = (id: string, base = false) => {
    const key = id + (base ? '#base' : '');
    let entry = views.get(key);
    if (!entry) {
      entry = (async () => {
        let bytes = await load(id);
        if (base) {
          const doc = await edit(bytes).catch(() => null);
          let removed = 0;
          for (const page of doc?.getPages() || []) {
            for (const object of readObjects(pdfLib, doc, page).filter(editable)) { removeObject(pdfLib, doc, page, object.ref); removed++; }
          }
          if (doc && removed) bytes = await doc.save({updateFieldAppearances: false});
        }
        return pdfjs.getDocument({data: bytes.slice(), BinaryDataFactory: Binary as any, wasmUrl: 'app/', useWorkerFetch: false,
          isEvalSupported: false, useSystemFonts: true, stopAtErrors: false, verbosity: 0} as any).promise;
      })();
      entry.catch(() => views.delete(key));
    } else views.delete(key);
    views.set(key, entry);
    if (views.size > 3) drop(views.keys().next().value!);
    return entry.catch((error: any) => {
      if (error?.name === 'PasswordException') throw Error(LOCKED);
      if (error?.name === 'InvalidPDFException') throw Error('This file is damaged, or it is not a PDF.');
      throw error;
    });
  };

  const jpeg = async (canvas: HTMLCanvasElement, quality: number) => {
    const blob = await new Promise<Blob | null>(done => canvas.toBlob(done, 'image/jpeg', quality));
    const size = {width: canvas.width, height: canvas.height};
    canvas.width = canvas.height = 0;
    if (!blob) throw Error('There is not enough memory to show this page.');
    return {bytes: new Uint8Array(await blob.arrayBuffer()), ...size};
  };
  const canvasOf = (width: number, height: number) => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width));
    canvas.height = Math.max(1, Math.round(height));
    return canvas;
  };
  /** Draws a page as it is shown, about `pixels` wide. The size it returns is in points. */
  const draw = async (id: string, page: number, pixels: number, base = false) => {
    const shown = await (await view(id, base)).getPage(page + 1);
    const {width, height} = shown.getViewport({scale: 1});
    const viewport = shown.getViewport({scale: Math.min(pixels / width, Math.sqrt(9e6 / (width * height)))});
    const canvas = canvasOf(viewport.width, viewport.height);
    const context = canvas.getContext('2d', {alpha: false})!;
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    // The print intent draws without waiting for screen refreshes, which a hidden web view never gets.
    await shown.render({canvas, viewport, intent: 'print'}).promise;
    shown.cleanup();
    return {canvas, width, height};
  };
  const picture = async (bytes: Uint8Array, maxSide = 3200) => {
    const url = URL.createObjectURL(new Blob([bytes as BlobPart]));
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = canvasOf(image.naturalWidth * scale, image.naturalHeight * scale);
      canvas.getContext('2d', {willReadFrequently: true})!.drawImage(image, 0, 0, canvas.width, canvas.height);
      return canvas;
    } catch {
      throw Error('That picture could not be opened.');
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  const items = async (id: string, page: number) => {
    const shown = await (await view(id)).getPage(page + 1);
    const content = await shown.getTextContent();
    return {shown, items: content.items.filter((item: any) => 'str' in item)};
  };
  const linesOf = async (id: string, page: number): Promise<TextLine[]> => {
    const {shown, items: runs} = await items(id, page);
    const [left, , , top] = shown.view;
    const lines: (TextLine & {base: number})[] = [];
    for (const {str, transform: [a, b, c, d, e, f], width} of runs) {
      if (!str.trim() || !width || Math.abs(b) > Math.abs(a) * .01) continue;
      const size = Math.hypot(c, d), x = e - left, base = top - f;
      const last = lines.at(-1);
      if (last && Math.abs(last.base - base) < size * .4 && x > last.quad[0] && x - last.quad[0] - last.quad[2] < size * 2) {
        const gap = x - last.quad[0] - last.quad[2];
        last.text += (gap > size * .15 && !last.text.endsWith(' ') ? ' ' : '') + str;
        last.quad[2] = x + width - last.quad[0];
        last.quad[1] = Math.min(last.quad[1], base - size * .85);
        last.quad[3] = Math.max(last.quad[3], size * 1.12);
      } else lines.push({text: str, base, quad: [x, base - size * .85, width, size * 1.12]});
    }
    return lines.map(({text, quad}) => ({text, quad}));
  };

  const writer = (doc: pdfLib.PDFDocument, texts: string[], fontName = 'Helvetica') =>
    textWriter(pdfLib, doc, texts, {fontName, loadFont: async () => ({fontkit: plainFontkit, bytes: await asset('hindi-font') as any})});

  /** One font per line of a text object: the standard one, or the Hindi one when it is needed. */
  const fontPicker = (doc: pdfLib.PDFDocument) => {
    const fonts = new Map<string, Promise<pdfLib.PDFFont>>();
    const get = (name: string, make: () => Promise<pdfLib.PDFFont>) => {
      if (!fonts.has(name)) fonts.set(name, make());
      return fonts.get(name)!;
    };
    return async (line: string, object: any) => {
      const name = {Times: 'TimesRoman', Courier: 'Courier'}[object.font as string] || 'Helvetica';
      const standard = await get(name, () => doc.embedFont((pdfLib.StandardFonts as any)[name]));
      const covers = (font: pdfLib.PDFFont) => { const known = new Set(font.getCharacterSet()); return [...line].every(char => known.has(char.codePointAt(0)!)); };
      if (covers(standard)) return standard;
      const hindi = await get('hindi', async () => { doc.registerFontkit(fontkit); return doc.embedFont(await asset('hindi-font'), {subset: true}); });
      if (covers(hindi)) return hindi;
      throw Error('Some of these characters cannot be printed on the page. Use English, Hindi or Western European letters.');
    };
  };

  const plain = (object: any): PageObject => {
    const {ref, imageRef, image, dirty, ...rest} = object;
    return rest;
  };

  return {
    async sample({out}) { return save(out, await makeSamplePdf(pdfLib as any)); },

    async info({id}) {
      const doc = await view(id);
      const pages = [];
      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i);
        pages.push({w: page.view[2] - page.view[0], h: page.view[3] - page.view[1], r: page.rotate});
      }
      const locked = await edit(await load(id)).then(() => false, () => true);
      return {pages, locked};
    },

    async render({id, page, width, out, base}) {
      const {bytes, ...result} = await jpeg((await draw(id, page, width, base)).canvas, .88);
      await writeFile(out, toBase64(bytes));
      return result;
    },

    async lines({id, page}) { return linesOf(id, page); },

    async objects({id}) {
      const doc = await edit(await load(id));
      return doc.getPages().map((page, p) => readObjects(pdfLib, doc, page).filter(editable).map((object: any, i: number) => ({...plain(object), id: p + '-' + i})));
    },

    async setObjects({id, page: index, objects}) {
      const doc = await edit(await load(id));
      const page = doc.getPage(index);
      for (const old of readObjects(pdfLib, doc, page).filter(editable)) removeObject(pdfLib, doc, page, old.ref);
      const fontFor = fontPicker(doc);
      const result: PageObject[] = [];
      for (const {id: key, ...object} of objects) {
        const next: any = {...object};
        if (next.kind === 'text') {
          const rows = next.text.split('\n');
          const widths = await Promise.all(rows.map(async (row: string) => row ? (await fontFor(row, next)).widthOfTextAtSize(row, next.size) : 0));
          next.w = Math.max(...widths, next.size) + 6;
          next.h = rows.length * next.size * 1.25 + 4;
        }
        await writeObject(pdfLib, doc, page, next, {fontFor} as any);
        result.push({...plain(next), id: key});
      }
      await save(id, await doc.save({updateFieldAppearances: false}), true);
      return result;
    },

    async copy({id, out}) { return save(out, await load(id)); },
    async rest() {
      fit(1);
      [...views.keys()].slice(0, -1).forEach(drop);
      return bytesOf.size;
    },

    async unlock({id, password, out}) {
      const wasm = await asset('qpdf.wasm'), bytes = await load(id);
      const access = await accessWith(wasm, bytes, password);
      if (access === 'none') return access;
      const open = await decrypt(wasm, bytes, password);
      if (!open) throw Error('This PDF uses a kind of lock that cannot be opened here.');
      await save(out, open);
      return access;
    },

    async lock({id, password, out}) {
      const locked = await encrypt(await asset('qpdf.wasm'), await load(id), password);
      if (!locked) throw Error('This PDF is damaged and cannot be locked.');
      await writeFile(out, toBase64(locked));
      return locked.length;
    },

    /**
     * Makes a new PDF from pictures of the pages, with the boxes painted over before each picture is taken.
     * Nothing is copied from the old file, so no words, attachments or earlier versions can stay behind in it.
     */
    async redact({id, boxes, out}) {
      const shown = await view(id);
      const doc = await pdfLib.PDFDocument.create();
      for (let index = 0; index < shown.numPages; index++) {
        const {canvas, width, height} = await draw(id, index, 1700);
        const context = canvas.getContext('2d')!, scale = canvas.width / width;
        context.fillStyle = '#000';
        for (const {box: [x, y, w, h]} of boxes.filter(({page}) => page === index)) {
          // A little wider than the box, so no edge of a letter shows.
          const left = Math.floor(x * scale) - 3, top = Math.floor(y * scale) - 3;
          context.fillRect(left, top, Math.ceil((x + w) * scale) + 3 - left, Math.ceil((y + h) * scale) + 3 - top);
        }
        const {bytes} = await jpeg(canvas, .85);
        doc.addPage([width, height]).drawImage(await doc.embedJpg(bytes), {x: 0, y: 0, width, height});
      }
      return save(out, await doc.save());
    },

    async plan({sources, plan, out, copy}) {
      const bytes = await applyPlan(pdfLib, {open: (source: Uint8Array) => edit(source)}, await Promise.all(sources.map(load)), plan, {copy});
      return save(out, bytes);
    },

    async photos({images, out}) {
      const doc = await pdfLib.PDFDocument.create();
      for (const id of images) {
        const {bytes, width, height} = await jpeg(await picture(await fromBase64(await readFile(id)), 2600), .85);
        const size = pageSize(width, height);
        doc.addPage([size.width, size.height]).drawImage(await doc.embedJpg(bytes), {x: 0, y: 0, ...size});
      }
      return save(out, await doc.save());
    },

    async stamp({id, text, color, out}) {
      const doc = await edit(await load(id));
      const {width, draw} = await writer(doc, [text], 'HelveticaBold');
      const tint = pdfLib.rgb(...(color.slice(1).match(/../g)!.map(part => parseInt(part, 16) / 255) as [number, number, number]));
      for (const page of doc.getPages()) {
        const [x, y, w, h] = pageBox(page), rotation = page.getRotation().angle, box = {x, y, width: w, height: h};
        const shown = displaySize(rotation, box);
        const angle = Math.atan2(shown.height, shown.width);
        const size = Math.min(shown.width / 4, Math.hypot(shown.width, shown.height) * .6 / width(text, 1));
        const long = width(text, size), cos = Math.cos(angle), sin = Math.sin(angle);
        const at = toPagePoint(rotation, box, shown.width / 2 - long / 2 * cos + size * .35 * sin, shown.height / 2 - long / 2 * sin - size * .35 * cos);
        draw(page, text, {...at, size, angle: angle * 180 / Math.PI + rotation, color: tint, opacity: .22});
      }
      return save(out, await doc.save({updateFieldAppearances: false}));
    },

    async numbers({id, position, out}) {
      const doc = await edit(await load(id));
      const total = doc.getPageCount();
      const {width, draw} = await writer(doc, ['0123456789 of']);
      doc.getPages().forEach((page, index) => {
        const [x, y, w, h] = pageBox(page), rotation = page.getRotation().angle, box = {x, y, width: w, height: h};
        const text = index + 1 + ' of ' + total;
        const spot = anchor(position, displaySize(rotation, box), width(text, 10), 10);
        draw(page, text, {...toPagePoint(rotation, box, spot.x, spot.y), size: 10, angle: rotation, color: pdfLib.rgb(.25, .28, .4)});
      });
      return save(out, await doc.save({updateFieldAppearances: false}));
    },

    async fields({id}) {
      const doc = await edit(await load(id));
      const result: Field[] = [];
      for (const field of doc.getForm().getFields()) {
        const name = field.getName();
        const hint = (field.acroField.dict.lookup(pdfLib.PDFName.of('TU')) as any)?.decodeText?.();
        const label = hint || name.split('.').at(-1)!.replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\[\d+\]/g, '').trim() || name;
        if (field.isReadOnly()) continue;
        if (field instanceof pdfLib.PDFTextField) result.push({name, label, kind: 'text', value: field.getText() || '', multiline: field.isMultiline()});
        else if (field instanceof pdfLib.PDFCheckBox) result.push({name, label, kind: 'check', value: field.isChecked() ? 'yes' : ''});
        else if (field instanceof pdfLib.PDFDropdown || field instanceof pdfLib.PDFOptionList) result.push({name, label, kind: 'choice', options: field.getOptions(), value: field.getSelected()[0] || ''});
        else if (field instanceof pdfLib.PDFRadioGroup) result.push({name, label, kind: 'choice', options: field.getOptions(), value: field.getSelected() || ''});
      }
      return result;
    },

    async fill({id, values, out}) {
      const doc = await edit(await load(id));
      const form = doc.getForm();
      const known = new Set((await doc.embedFont(pdfLib.StandardFonts.Helvetica)).getCharacterSet());
      let hindi: pdfLib.PDFFont | null = null;
      for (const [name, value] of Object.entries(values)) {
        const field = form.getField(name);
        if (field instanceof pdfLib.PDFTextField) {
          field.setText(value || undefined);
          if ([...value].some(char => char !== '\n' && !known.has(char.codePointAt(0)!))) {
            if (!hindi) { doc.registerFontkit(fontkit); hindi = await doc.embedFont(await asset('hindi-font'), {subset: true}); }
            field.updateAppearances(hindi);
          }
        } else if (field instanceof pdfLib.PDFCheckBox) value ? field.check() : field.uncheck();
        else if (field instanceof pdfLib.PDFDropdown || field instanceof pdfLib.PDFOptionList || field instanceof pdfLib.PDFRadioGroup) value ? field.select(value) : field.clear();
      }
      return save(out, await doc.save());
    },

    async docx({id, out, title}) {
      const doc = await view(id);
      const pages = [];
      for (let i = 0; i < doc.numPages; i++) pages.push(paragraphsFromItems((await items(id, i)).items));
      if (!pages.some(page => page.length)) throw Error('There is no text in this PDF yet. Use Read text on it first, then convert it.');
      const bytes = buildDocx(pages, fflate, title);
      await writeFile(out, toBase64(bytes));
      return bytes.length;
    },

    /** Shrinks photos inside the PDF. Text, links and forms are left alone. */
    async compress({id, out}) {
      const before = await load(id);
      const doc = await edit(before);
      const name = (key: string) => pdfLib.PDFName.of(key);
      for (const [ref, object] of doc.context.enumerateIndirectObjects()) {
        if (!(object instanceof pdfLib.PDFRawStream) || object.dict.lookup(name('Subtype')) !== name('Image')) continue;
        if (object.dict.lookup(name('Filter')) !== name('DCTDecode') || object.contents.length < 40_000) continue;
        const space = object.dict.lookup(name('ColorSpace'));
        if ((space !== name('DeviceRGB') && space !== name('DeviceGray')) || object.dict.has(name('Decode'))) continue;
        try {
          const {bytes, width, height} = await jpeg(await picture(object.contents, 1600), .6);
          if (bytes.length > object.contents.length * .9) continue;
          const dict = object.dict.clone(doc.context);
          dict.set(name('Width'), pdfLib.PDFNumber.of(width));
          dict.set(name('Height'), pdfLib.PDFNumber.of(height));
          dict.set(name('ColorSpace'), name('DeviceRGB'));
          dict.set(name('Length'), pdfLib.PDFNumber.of(bytes.length));
          doc.context.assign(ref, pdfLib.PDFRawStream.of(dict, bytes));
        } catch { /* A picture the phone cannot decode stays as it is. */ }
      }
      const after = await doc.save({updateFieldAppearances: false});
      return save(out, after.length < before.length ? after : before);
    },

    /** Writes a new file with the signatures drawn into the page, so they cannot be moved. */
    async sign({id, objects, out}) {
      const doc = await edit(await load(id));
      const fontFor = fontPicker(doc);
      for (const {page, object: {id: key, ...object}} of objects) await writeObject(pdfLib, doc, doc.getPage(page), object, {fontFor} as any);
      flattenObjects(pdfLib, doc);
      return save(out, await doc.save({updateFieldAppearances: false}));
    },

    async signPlaces({id}) {
      const places: {page: number; quad: Quad}[] = [];
      const doc = await edit(await load(id));
      const pages = doc.getPages();
      const signature = pdfLib.PDFName.of('Sig');
      pages.forEach((page, index) => {
        const annots = page.node.Annots();
        for (let i = 0; annots && i < annots.size(); i++) {
          const dict = annots.lookupMaybe(i, pdfLib.PDFDict);
          const kind = dict?.lookup(pdfLib.PDFName.of('FT')) ?? (dict?.lookup(pdfLib.PDFName.of('Parent')) as any)?.lookup?.(pdfLib.PDFName.of('FT'));
          if (kind !== signature) continue;
          const [x1, y1, x2, y2] = dict!.lookup(pdfLib.PDFName.of('Rect'), pdfLib.PDFArray).asArray().map((n: any) => n.asNumber());
          const [left, bottom, , h] = pageBox(page);
          places.push({page: index, quad: [Math.min(x1, x2) - left, bottom + h - Math.max(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1)]});
        }
      });
      if (places.length) return places;
      for (let page = 0; page < pages.length; page++) {
        for (const {text, quad: [x, y, w, h]} of await linesOf(id, page)) {
          if (!/^\W*(sign(ature|ed)?( here| of .{1,30}| by)?|applicant'?s signature|हस्ताक्षर)\W*$/i.test(text.replace(/_+/g, ' ').trim())) continue;
          const room = pageBox(pages[page])[2] - x - w;
          // Beside the label when a line follows it, or just above it.
          places.push({page, quad: /_|:\s*$/.test(text) && room > 150 ? [x + (text.includes('_') ? w * .3 : w + 8), y - 26, 160, 40] : [x, Math.max(0, y - 44), 160, 40]});
        }
      }
      return places;
    },

    async text({id}) {
      const doc = await view(id);
      const pages: string[] = [];
      for (let i = 0; i < doc.numPages; i++) pages.push((await items(id, i)).items.map((item: any) => item.str + (item.hasEOL ? '\n' : '')).join('').trim());
      return pages;
    },

    /** Pages that are only pictures, and pages this app has read before. */
    async unread({id}) {
      const doc = await edit(await load(id));
      const result: boolean[] = [];
      for (const [i, page] of doc.getPages().entries()) result.push(page.node.has(pdfLib.PDFName.of(READ)) || !(await items(id, i)).items.some((item: any) => item.str.trim()));
      return result;
    },

    /** Adds the recognised words as invisible text, so a scan can be searched and copied in any PDF app. */
    async textLayer({id, pages, out}) {
      const doc = await edit(await load(id));
      const shown = await view(id);
      const font = addInvisibleFont(doc, await emptyFont(await asset('hindi-font')));
      for (const {page: index, words} of pages) {
        const viewport = (await shown.getPage(index + 1)).getViewport({scale: 1});
        const page = doc.getPage(index);
        const before = page.node.get(pdfLib.PDFName.of(READ));
        if (before instanceof pdfLib.PDFRef) {
          // Reading a page again replaces the words from last time.
          const contents = page.node.Contents();
          const at = contents instanceof pdfLib.PDFArray ? contents.indexOf(before) : undefined;
          if (at !== undefined) (contents as pdfLib.PDFArray).remove(at);
          page.node.delete(pdfLib.PDFName.of(READ));
        }
        const key = page.node.newFontDictionary('PDFStudioRead', font);
        for (const {text, box: [left, top, right, bottom]} of words) {
          const width = (right - left) * viewport.width, height = (bottom - top) * viewport.height;
          if (!(text && width > 0 && height > 0)) continue;
          const [x, y] = viewport.convertToPdfPoint(left * viewport.width, bottom * viewport.height);
          page.pushOperators(...invisibleWord(key, text, {x, y, width, height, angle: viewport.rotation}));
        }
        const layer = (page as any).contentStreamRef;
        if (layer) page.node.set(pdfLib.PDFName.of(READ), layer);
      }
      return save(out, await doc.save({updateFieldAppearances: false}));
    },

    async findPage({id}) {
      const canvas = await picture(fromBase64(await readFile(id)));
      const {width, height} = canvas;
      const small = canvasOf(width * 320 / Math.max(width, height), height * 320 / Math.max(width, height));
      const context = small.getContext('2d')!;
      context.drawImage(canvas, 0, 0, small.width, small.height);
      const found = findDocument(toGray(context.getImageData(0, 0, small.width, small.height)), small.width, small.height);
      const corners = found && scaleQuad(found, width / small.width);
      canvas.width = canvas.height = 0;
      return {width, height, corners};
    },

    async flattenPhoto({id, corners, filter, maxSide, out}) {
      const source = await picture(fromBase64(await readFile(id)));
      const flat = warp(source.getContext('2d')!.getImageData(0, 0, source.width, source.height), corners, flatSize(corners, maxSide));
      source.width = source.height = 0;
      applyFilter(flat, filter);
      const canvas = canvasOf(flat.width, flat.height);
      canvas.getContext('2d')!.putImageData(new ImageData(flat.data as any, flat.width, flat.height), 0, 0);
      const {bytes, ...size} = await jpeg(canvas, .85);
      await writeFile(out, toBase64(bytes));
      return size;
    },
  };
}

