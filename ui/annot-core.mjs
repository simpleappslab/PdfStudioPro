// PDF Studio Pro: objects placed on a page (text, drawings, shapes, images, highlights, notes).
// Each one is saved as a standard PDF annotation, so other readers show it, plus a small private
// record that lets this app move, restyle or delete it after the file is reopened.
//
// Objects live in "page space": points, origin at the top left of the unrotated page, y down.
// `r` turns an object clockwise about its centre.

export const RECORD = 'PDFStudioPro';
const VERSION = 1;
export const KINDS = ['text', 'ink', 'line', 'arrow', 'rect', 'ellipse', 'highlight', 'underline', 'strike', 'image', 'note'];
export const MARKS = new Set(['highlight', 'underline', 'strike']);
const LINE_HEIGHT = 1.25;
export {LINE_HEIGHT};

const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;
const round = value => Math.round(value * 100) / 100;
const n = value => String(round(value));
const color = (hex, op) => (/^#[0-9a-f]{6}$/i.test(hex) ? hex : '#000000').slice(1).match(/../g)
  .map(part => n(parseInt(part, 16) / 255)).join(' ') + ' ' + op;
const rgbArray = hex => (/^#[0-9a-f]{6}$/i.test(hex) ? hex : '#000000').slice(1).match(/../g).map(part => parseInt(part, 16) / 255);

/** The layer transform that lays page space over a page shown at `rotation`, for zoom 1. */
export function layerTransform(rotation, width, height) {
  switch (((rotation % 360) + 360) % 360) {
    case 90: return [0, 1, -1, 0, height, 0];
    case 180: return [-1, 0, 0, -1, width, height];
    case 270: return [0, -1, 1, 0, 0, width];
    default: return [1, 0, 0, 1, 0, 0];
  }
}
/** Shown-page point (zoom 1) to page space. */
export function toPageSpace(rotation, width, height, x, y) {
  switch (((rotation % 360) + 360) % 360) {
    case 90: return [y, height - x];
    case 180: return [width - x, height - y];
    case 270: return [width - y, x];
    default: return [x, y];
  }
}

/** Bounding box of an object after its own rotation, in page space. */
export function bounds(object) {
  if (MARKS.has(object.kind)) {
    const xs = object.quads.flatMap(q => [q[0], q[0] + q[2]]), ys = object.quads.flatMap(q => [q[1], q[1] + q[3]]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }
  const angle = finite(object.r) * Math.PI / 180;
  const cos = Math.abs(Math.cos(angle)), sin = Math.abs(Math.sin(angle));
  const w = object.w * cos + object.h * sin, h = object.w * sin + object.h * cos;
  const cx = object.x + object.w / 2, cy = object.y + object.h / 2;
  return [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2];
}

/** New geometry when a corner or edge handle is dragged by (dx, dy) in page space. */
export function resize(object, handle, dx, dy, {keepRatio = false, min = 8} = {}) {
  const angle = finite(object.r) * Math.PI / 180;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const lx = dx * cos + dy * sin, ly = -dx * sin + dy * cos;
  const east = handle.includes('e'), west = handle.includes('w'), north = handle.includes('n'), south = handle.includes('s');
  let w = Math.max(min, object.w + (east ? lx : west ? -lx : 0));
  let h = Math.max(min, object.h + (south ? ly : north ? -ly : 0));
  if (keepRatio && object.w && object.h) {
    const scale = (east || west) && (north || south) ? Math.max(w / object.w, h / object.h) : east || west ? w / object.w : h / object.h;
    w = Math.max(min, object.w * scale);
    h = Math.max(min, object.h * scale);
  }
  // Keep the opposite side still, in the object's own turned frame.
  const shiftX = (w - object.w) / 2 * (west ? -1 : east ? 1 : 0), shiftY = (h - object.h) / 2 * (north ? -1 : south ? 1 : 0);
  const cx = object.x + object.w / 2 + shiftX * cos - shiftY * sin;
  const cy = object.y + object.h / 2 + shiftX * sin + shiftY * cos;
  return {x: cx - w / 2, y: cy - h / 2, w, h};
}

/** Fewer points for a freehand line, keeping its shape (Ramer-Douglas-Peucker). */
export function simplify(points, tolerance = .6) {
  if (points.length < 3) return points.slice();
  const keep = new Set([0, points.length - 1]);
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = points[a], [bx, by] = points[b];
    const length = Math.hypot(bx - ax, by - ay);
    let far = 0, index = -1;
    for (let i = a + 1; i < b; i++) {
      const [x, y] = points[i];
      const distance = length ? Math.abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / length : Math.hypot(x - ax, y - ay);
      if (distance > far) { far = distance; index = i; }
    }
    if (far > tolerance) { keep.add(index); stack.push([a, index], [index, b]); }
  }
  return points.filter((_, index) => keep.has(index));
}

/** Cubic segments through the points: [[x, y], [c1x, c1y, c2x, c2y, x, y], …]. */
export function smooth(points) {
  if (points.length < 2) return points.length ? [points[0], [...points[0], ...points[0], points[0][0] + .01, points[0][1]]] : [];
  const result = [points[0]];
  for (let i = 0; i < points.length - 1; i++) {
    const before = points[i - 1] || points[i], from = points[i], to = points[i + 1], after = points[i + 2] || to;
    result.push([from[0] + (to[0] - before[0]) / 6, from[1] + (to[1] - before[1]) / 6,
      to[0] - (after[0] - from[0]) / 6, to[1] - (after[1] - from[1]) / 6, to[0], to[1]]);
  }
  return result;
}

/** Builds an ink object from strokes in page space. */
export function inkFrom(strokes, style) {
  const paths = strokes.map(stroke => simplify(stroke)).filter(stroke => stroke.length);
  const pad = style.width / 2 + 1;
  const xs = paths.flat().map(point => point[0]), ys = paths.flat().map(point => point[1]);
  const x = Math.min(...xs) - pad, y = Math.min(...ys) - pad;
  const w = Math.max(...xs) + pad - x, h = Math.max(...ys) + pad - y;
  return {kind: 'ink', r: 0, ...style, x, y, w, h, vw: w, vh: h,
    paths: paths.map(path => path.map(([px, py]) => [round(px - x), round(py - y)]))};
}

/** Line ends in the object's own box, for lines and arrows (`flip` runs bottom-left to top-right). */
export function lineEnds(object) {
  const pad = padding(object);
  const start = [object.fromRight ? object.w - pad : pad, object.fromBottom ? object.h - pad : pad];
  return [start, [object.w - start[0], object.h - start[1]]];
}
export const padding = object => object.width / 2 + (object.kind === 'arrow' ? object.width * 2.2 : 1);
export function arrowHead([from, to], width) {
  const angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
  const size = 6 + width * 2.4;
  return [.45, -.45].map(turn => [to[0] - size * Math.cos(angle + turn), to[1] - size * Math.sin(angle + turn)]);
}
export function lineFrom(kind, from, to, style) {
  const pad = padding({kind, ...style});
  return {kind, r: 0, ...style, x: Math.min(from[0], to[0]) - pad, y: Math.min(from[1], to[1]) - pad,
    w: Math.abs(from[0] - to[0]) + pad * 2, h: Math.abs(from[1] - to[1]) + pad * 2,
    fromRight: from[0] > to[0], fromBottom: from[1] > to[1]};
}

// ---- Records --------------------------------------------------------------

const PRIVATE = new Set(['id', 'ref', 'image', 'dirty', 'imageRef']);
export function toRecord(object) {
  return JSON.stringify({v: VERSION, ...Object.fromEntries(Object.entries(object).filter(([key]) => !PRIVATE.has(key)))});
}
export function fromRecord(text) {
  let data;
  try { data = JSON.parse(text); } catch { return null; }
  if (!data || data.v !== VERSION || !KINDS.includes(data.kind)) return null;
  const numbers = MARKS.has(data.kind) ? [] : ['x', 'y', 'w', 'h'];
  if (numbers.some(key => !Number.isFinite(data[key]) || Math.abs(data[key]) > 1e5)) return null;
  if (MARKS.has(data.kind) && !(Array.isArray(data.quads) && data.quads.length && data.quads.every(q => Array.isArray(q) && q.length === 4 && q.every(Number.isFinite)))) return null;
  if (data.kind === 'ink' && !(Array.isArray(data.paths) && data.paths.every(path => Array.isArray(path) && path.length && path.every(point => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite))) && data.vw > 0 && data.vh > 0)) return null;
  if (!/^#[0-9a-f]{6}$/i.test(data.color || '#000000') || (data.fill && !/^#[0-9a-f]{6}$/i.test(data.fill))) return null;
  if (data.kind === 'text' && !(typeof data.text === 'string' && data.text.length <= 20000 && data.size > 0 && data.size < 1000)) return null;
  if (data.text !== undefined && typeof data.text !== 'string') return null;
  data.r = finite(data.r);
  delete data.v;
  return data;
}

// ---- Appearance -----------------------------------------------------------

function curve(segments, map) {
  return segments.map((part, index) => index === 0
    ? map(part[0], part[1]).map(n).join(' ') + ' m'
    : [map(part[0], part[1]), map(part[2], part[3]), map(part[4], part[5])].flat().map(n).join(' ') + ' c').join('\n');
}
const ELLIPSE = .5522848;

/** Content operators for an object drawn in a w × h box with y up. */
function appearance(object, fonts) {
  const {w, h} = object;
  const flip = (x, y) => [x, h - y];
  const at = point => flip(...point).map(n).join(' ');
  switch (object.kind) {
    case 'ink': {
      const sx = w / object.vw, sy = h / object.vh;
      return [color(object.color, 'RG'), n(object.width) + ' w 1 J 1 j',
        ...object.paths.map(path => curve(smooth(path), (x, y) => flip(x * sx, y * sy)) + ' S')].join('\n');
    }
    case 'line': case 'arrow': {
      const ends = lineEnds(object);
      const parts = [color(object.color, 'RG'), n(object.width) + ' w 1 J 1 j', at(ends[0]) + ' m ' + at(ends[1]) + ' l S'];
      if (object.kind === 'arrow') {
        const [a, b] = arrowHead(ends, object.width);
        parts.push(at(a) + ' m ' + at(ends[1]) + ' l ' + at(b) + ' l S');
      }
      return parts.join('\n');
    }
    case 'rect': case 'ellipse': {
      const line = object.width || 0, i = line / 2;
      const parts = [];
      if (object.fill) parts.push(color(object.fill, 'rg'));
      if (line) parts.push(color(object.color, 'RG'), n(line) + ' w');
      if (object.kind === 'rect') parts.push([i, i, w - line, h - line].map(n).join(' ') + ' re');
      else {
        const rx = w / 2 - i, ry = h / 2 - i, cx = w / 2, cy = h / 2, kx = rx * ELLIPSE, ky = ry * ELLIPSE;
        parts.push([cx + rx, cy].map(n).join(' ') + ' m',
          [cx + rx, cy + ky, cx + kx, cy + ry, cx, cy + ry].map(n).join(' ') + ' c',
          [cx - kx, cy + ry, cx - rx, cy + ky, cx - rx, cy].map(n).join(' ') + ' c',
          [cx - rx, cy - ky, cx - kx, cy - ry, cx, cy - ry].map(n).join(' ') + ' c',
          [cx + kx, cy - ry, cx + rx, cy - ky, cx + rx, cy].map(n).join(' ') + ' c h');
      }
      parts.push(object.fill && line ? 'B' : object.fill ? 'f' : line ? 'S' : 'n');
      return parts.join('\n');
    }
    case 'text': {
      const parts = [];
      if (object.fill) parts.push(color(object.fill, 'rg'), '0 0 ' + n(w) + ' ' + n(h) + ' re f');
      parts.push('BT', color(object.color, 'rg'));
      const lines = object.lines?.length ? object.lines : object.text.split('\n');
      lines.forEach((line, index) => {
        if (!line) return;
        const font = fonts.for(line);
        const width = font.widthOfTextAtSize(line, object.size);
        const x = object.align === 'center' ? (w - width) / 2 : object.align === 'right' ? w - width - TEXT_PAD : TEXT_PAD;
        const y = h - TEXT_PAD - object.size * (LINE_HEIGHT * index + (BASELINE[object.font] || BASELINE.Helvetica));
        parts.push('/' + fonts.name(font) + ' ' + n(object.size) + ' Tf 1 0 0 1 ' + n(x) + ' ' + n(y) + ' Tm ' + font.encodeText(line).toString() + ' Tj');
      });
      parts.push('ET');
      return parts.join('\n');
    }
    case 'image': return n(w) + ' 0 0 ' + n(h) + ' 0 0 cm /Img Do';
    case 'note': return [color(object.color, 'rg'), '.35 .3 .1 RG 1 w', '1 5 m 1 ' + n(h - 1) + ' l ' + n(w - 1) + ' ' + n(h - 1) + ' l ' + n(w - 1) + ' 5 l ' + n(w * .5) + ' 5 l ' + n(w * .3) + ' 1 l ' + n(w * .3) + ' 5 l h B',
      [.68, .5].map(level => n(w * .22) + ' ' + n(h * level + 1) + ' m ' + n(w * .78) + ' ' + n(h * level + 1) + ' l S').join('\n')].join('\n');
    default: return '';
  }
}
export const TEXT_PAD = 2;
// Where a browser puts the baseline inside a 1.25 line, in ems, for each family.
const BASELINE = {Helvetica: .97, Times: .963, Courier: .891};

const SUBTYPES = {text: 'FreeText', ink: 'Ink', line: 'Line', arrow: 'Line', rect: 'Square', ellipse: 'Circle', highlight: 'Highlight', underline: 'Underline', strike: 'StrikeOut', image: 'Stamp', note: 'Text'};

/** The visible page box in PDF units: [left, bottom, width, height]. */
export function pageBox(page) {
  const media = page.getMediaBox(), crop = page.getCropBox();
  const left = Math.max(media.x, crop.x), bottom = Math.max(media.y, crop.y);
  const right = Math.min(media.x + media.width, crop.x + crop.width), top = Math.min(media.y + media.height, crop.y + crop.height);
  if (right <= left || top <= bottom) return [media.x, media.y, media.width, media.height];
  return [left, bottom, right - left, top - bottom];
}

/** A PDF date string such as D:20261223181500Z. */
export const pdfDate = date => 'D:' + date.toISOString().replace(/[-:T]/g, '').slice(0, 14) + 'Z';

/**
 * Writes one object as an annotation and returns its reference. `fontFor(line, object)` returns an
 * embedded pdf-lib font that can encode the line.
 */
export async function writeObject(lib, doc, page, object, {fontFor, now = new Date()} = {}) {
  const {context} = doc;
  const {PDFName, PDFHexString} = lib;
  const [left, bottom, , pageHeight] = pageBox(page);
  const toPdf = (x, y) => [left + x, bottom + pageHeight - y];
  const box = bounds(object);
  const [x1, y2] = toPdf(box[0], box[1]), [x2, y1] = toPdf(box[2], box[3]);
  const mark = MARKS.has(object.kind);
  const w = mark ? x2 - x1 : object.w, h = mark ? y2 - y1 : object.h;
  const resources = {};
  let content;

  if (mark) {
    const quads = object.quads.map(([x, y, qw, qh]) => [...toPdf(x, y), qw, qh]);
    if (object.kind === 'highlight') {
      resources.ExtGState = {G: context.register(context.obj({Type: 'ExtGState', BM: 'Multiply', ca: 1}))};
      content = '/G gs ' + color(object.color, 'rg') + '\n' + quads.map(([x, y, qw, qh]) => [x - x1, y - qh - y1, qw, qh].map(n).join(' ') + ' re f').join('\n');
    } else {
      content = color(object.color, 'RG') + '\n' + quads.map(([x, y, qw, qh]) => {
        const line = y - y1 - qh * (object.kind === 'underline' ? .93 : .55);
        return n(Math.max(.8, qh * .06)) + ' w ' + n(x - x1) + ' ' + n(line) + ' m ' + n(x - x1 + qw) + ' ' + n(line) + ' l S';
      }).join('\n');
    }
  } else {
    const fonts = {used: new Map(),
      for(line) { return this.lookup.get(line); },
      name(font) { if (!this.used.has(font)) this.used.set(font, 'F' + this.used.size); return this.used.get(font); },
      lookup: new Map()};
    if (object.kind === 'text') for (const line of object.lines?.length ? object.lines : object.text.split('\n')) if (line) fonts.lookup.set(line, await fontFor(line, object));
    if (object.kind === 'image') {
      if (!object.imageRef) {
        const embedded = object.image.type === 'image/jpeg' ? await doc.embedJpg(object.image.bytes) : await doc.embedPng(object.image.bytes);
        await embedded.embed();
        object.imageRef = embedded.ref;
      }
      resources.XObject = {Img: object.imageRef};
    }
    content = appearance({...object, w, h}, fonts);
    if (fonts.used.size) resources.Font = Object.fromEntries([...fonts.used].map(([font, name]) => [name, font.ref]));
    if (object.opacity && object.opacity < 1) {
      resources.ExtGState = {G: context.register(context.obj({Type: 'ExtGState', CA: object.opacity, ca: object.opacity}))};
      content = '/G gs\n' + content;
    }
  }

  const angle = mark ? 0 : -finite(object.r) * Math.PI / 180;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const stream = context.flateStream(content, {Type: 'XObject', Subtype: 'Form', BBox: [0, 0, w, h],
    Matrix: [cos, sin, -sin, cos, 0, 0], Resources: resources});
  const dict = {
    Type: 'Annot', Subtype: SUBTYPES[object.kind], Rect: [x1, y1, x2, y2], F: 4, P: page.ref,
    C: rgbArray(object.color || '#000000'), M: PDFHexString.fromText(pdfDate(now)), AP: {N: context.register(stream)},
    [RECORD]: PDFHexString.fromText(toRecord(object)),
  };
  if (object.text) dict.Contents = PDFHexString.fromText(object.text);
  if (object.opacity && object.opacity < 1) dict.CA = object.opacity;
  if (object.kind === 'text') {
    dict.DA = lib.PDFString.of(color(object.color, 'rg') + ' /Helv ' + n(object.size) + ' Tf');
    dict.Q = {center: 1, right: 2}[object.align] || 0;
    dict.C = object.fill ? rgbArray(object.fill) : [];
  }
  if (mark) dict.QuadPoints = object.quads.flatMap(([x, y, qw, qh]) => [...toPdf(x, y), ...toPdf(x + qw, y), ...toPdf(x, y + qh), ...toPdf(x + qw, y + qh)]);
  if (object.kind === 'rect' || object.kind === 'ellipse') {
    dict.BS = {W: object.width || 0};
    if (object.fill) dict.IC = rgbArray(object.fill);
  }
  if (object.kind === 'line' || object.kind === 'arrow' || object.kind === 'ink') {
    const cx = object.x + object.w / 2, cy = object.y + object.h / 2;
    const c = Math.cos(-angle), s = Math.sin(-angle);
    const place = ([x, y]) => toPdf(cx + (x - w / 2) * c - (y - h / 2) * s, cy + (x - w / 2) * s + (y - h / 2) * c);
    dict.BS = {W: object.width};
    if (object.kind === 'ink') dict.InkList = object.paths.map(path => path.flatMap(([x, y]) => place([x * w / object.vw, y * h / object.vh])));
    else {
      dict.L = lineEnds(object).flatMap(place);
      if (object.kind === 'arrow') dict.LE = ['None', 'OpenArrow'];
    }
  }
  if (object.kind === 'note') { dict.Name = 'Comment'; dict.F = 4 | 8 | 16; dict.T = PDFHexString.fromText('PDF Studio Pro'); }

  const value = context.obj(dict);
  if (object.ref) {
    dropAppearance(lib, doc, object.ref, object.imageRef);
    context.assign(object.ref, value);
    return object.ref;
  }
  const ref = context.register(value);
  page.node.addAnnot(ref);
  return ref;
}

function dropAppearance(lib, doc, ref) {
  const old = doc.context.lookup(ref);
  const normal = old?.lookup?.(lib.PDFName.of('AP'))?.get?.(lib.PDFName.of('N'));
  if (normal instanceof lib.PDFRef) doc.context.delete(normal);
}

export function removeObject(lib, doc, page, ref) {
  const annots = page.node.Annots();
  if (annots) for (let i = annots.size() - 1; i >= 0; i--) if (annots.get(i) === ref) annots.remove(i);
  dropAppearance(lib, doc, ref);
  doc.context.delete(ref);
}

/** Reads back the objects this app saved on a page: [{…object, ref, imageRef}]. */
export function readObjects(lib, doc, page) {
  const annots = page.node.Annots();
  const result = [];
  if (!annots) return result;
  for (let i = 0; i < annots.size(); i++) {
    const ref = annots.get(i);
    const dict = annots.lookup(i);
    if (!(ref instanceof lib.PDFRef) || !(dict instanceof lib.PDFDict)) continue;
    const record = dict.lookup(lib.PDFName.of(RECORD));
    if (!record?.decodeText) continue;
    const object = fromRecord(record.decodeText());
    if (!object) continue;
    object.ref = ref;
    if (object.kind === 'image') {
      const resources = dict.lookup(lib.PDFName.of('AP'))?.lookup(lib.PDFName.of('N'))?.dict?.lookup(lib.PDFName.of('Resources'));
      object.imageRef = resources?.lookup(lib.PDFName.of('XObject'))?.get(lib.PDFName.of('Img'));
      if (!object.imageRef) continue;
    }
    result.push(object);
  }
  return result;
}

/** Raw pixels or the JPEG file of an embedded image: {jpeg} or {width, height, rgba}. */
export function readImage(lib, doc, ref) {
  const stream = doc.context.lookup(ref);
  if (!(stream instanceof lib.PDFRawStream)) return null;
  const get = key => stream.dict.lookup(lib.PDFName.of(key));
  if (get('Filter')?.decodeText?.() === 'DCTDecode') return {jpeg: stream.getContents()};
  const width = get('Width')?.asNumber(), height = get('Height')?.asNumber();
  if (!width || !height || get('BitsPerComponent')?.asNumber() !== 8) return null;
  const channels = get('ColorSpace')?.decodeText?.() === 'DeviceGray' ? 1 : 3;
  const pixels = lib.decodePDFRawStream(stream).decode();
  const mask = get('SMask');
  const alpha = mask instanceof lib.PDFRawStream ? lib.decodePDFRawStream(mask).decode() : null;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    for (let c = 0; c < 3; c++) rgba[i * 4 + c] = pixels[i * channels + (channels === 1 ? 0 : c)];
    rgba[i * 4 + 3] = alpha ? alpha[i] : 255;
  }
  return {width, height, rgba};
}

/** Draws this app's objects into the page content and removes the annotations. Returns how many. */
export function flattenObjects(lib, doc) {
  const {PDFName, PDFDict, PDFRef} = lib;
  let count = 0;
  for (const page of doc.getPages()) {
    const annots = page.node.Annots();
    if (!annots) continue;
    const parts = [];
    for (let i = 0; i < annots.size(); i++) {
      const dict = annots.lookup(i);
      if (!(dict instanceof PDFDict) || !dict.has(PDFName.of(RECORD))) continue;
      const ref = annots.get(i);
      const normal = dict.lookup(PDFName.of('AP'))?.get(PDFName.of('N'));
      const form = doc.context.lookup(normal)?.dict;
      if (normal instanceof PDFRef && form && dict.lookup(PDFName.of('Subtype'))?.decodeText() !== 'Text') {
        const [x1, y1] = [0, 1].map(k => dict.lookup(PDFName.of('Rect')).lookup(k).asNumber());
        const w = form.lookup(PDFName.of('BBox')).lookup(2).asNumber(), h = form.lookup(PDFName.of('BBox')).lookup(3).asNumber();
        const [a, b, c, d] = [0, 1, 2, 3].map(k => form.lookup(PDFName.of('Matrix')).lookup(k).asNumber());
        const minX = Math.min(0, a * w, c * h, a * w + c * h), minY = Math.min(0, b * w, d * h, b * w + d * h);
        const name = page.node.newXObject('Obj', normal);
        parts.push('q 1 0 0 1 ' + n(x1 - minX) + ' ' + n(y1 - minY) + ' cm ' + name.toString() + ' Do Q');
        count++;
      }
      annots.remove(i--);
      if (ref instanceof PDFRef) doc.context.delete(ref);
    }
    if (parts.length) {
      const {context} = doc;
      page.node.normalize();
      const start = context.register(context.flateStream('q\n')), end = context.register(context.flateStream('\nQ\n' + parts.join('\n')));
      page.node.wrapContentStreams(start, end);
    }
  }
  return count;
}
