import {
  BlendMode, LineCapStyle, LineJoinStyle, PDFDocument, PDFPage, StandardFonts, degrees, lineTo, moveTo,
  popGraphicsState, pushGraphicsState, rgb, setLineCap, setLineJoin, setLineWidth, setStrokingColor, stroke,
} from 'pdf-lib';
import { HIGHLIGHT, INK, INK_WIDTH, Mark, Point, SIGN_WIDTH } from './marks';

export type OpenError = 'password' | 'damaged' | 'letters' | 'image';
export class PdfError extends Error {
  constructor(public reason: OpenError) { super(reason); }
}

export async function loadPdf(bytes: Uint8Array): Promise<PDFDocument> {
  try {
    return await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (error) {
    throw new PdfError(/encrypt/i.test(String(error)) ? 'password' : 'damaged');
  }
}

const hex = (value: string) => rgb(parseInt(value.slice(1, 3), 16) / 255, parseInt(value.slice(3, 5), 16) / 255, parseInt(value.slice(5, 7), 16) / 255);

// Turns a position on the page as seen into PDF coordinates, for every page rotation.
export function pageMap(box: { x: number; y: number; width: number; height: number }, angle: number) {
  const turn = ((angle % 360) + 360) % 360;
  const sideways = turn === 90 || turn === 270;
  const point = ([u, v]: Point): { x: number; y: number } => {
    const [px, py] = turn === 90 ? [v, u] : turn === 180 ? [1 - u, v] : turn === 270 ? [1 - v, 1 - u] : [u, 1 - v];
    return { x: box.x + px * box.width, y: box.y + py * box.height };
  };
  return { point, turn, width: sideways ? box.height : box.width, height: sideways ? box.width : box.height };
}

function drawStroke(page: PDFPage, points: { x: number; y: number }[], width: number, color: string) {
  if (!points.length) return;
  const [first, ...rest] = points;
  page.pushOperators(
    pushGraphicsState(), setLineCap(LineCapStyle.Round), setLineJoin(LineJoinStyle.Round), setLineWidth(width), setStrokingColor(hex(color)),
    moveTo(first.x, first.y), ...(rest.length ? rest : [first]).map(p => lineTo(p.x, p.y)), stroke(), popGraphicsState(),
  );
}

export async function applyMarks(bytes: Uint8Array, marks: Mark[]): Promise<Uint8Array> {
  const doc = await loadPdf(bytes);
  const regular = await doc.embedFont(StandardFonts.TimesRoman);
  const bold = await doc.embedFont(StandardFonts.TimesRomanBold);
  for (const mark of marks) {
    const page = doc.getPage(mark.page - 1);
    const map = pageMap(page.getCropBox(), page.getRotation().angle);
    if (mark.type === 'ink') {
      drawStroke(page, mark.points.map(map.point), INK_WIDTH * map.width, INK);
    } else if (mark.type === 'highlight') {
      const a = map.point([mark.x, mark.y]);
      const b = map.point([mark.x + mark.w, mark.y + mark.h]);
      page.drawRectangle({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y), color: hex(HIGHLIGHT), blendMode: BlendMode.Multiply });
    } else if (mark.type === 'text') {
      if (!mark.text.trim()) continue;
      const face = mark.bold ? bold : regular;
      try { face.encodeText(mark.text); } catch { throw new PdfError('letters'); }
      const size = mark.size * map.width;
      page.drawText(mark.text, { ...map.point([mark.x, mark.y + (size * 0.95) / map.height]), size, font: face, color: hex('#14161f'), rotate: degrees(map.turn) });
    } else {
      const h = (mark.w * map.width * mark.ratio) / map.height;
      for (const line of mark.strokes) {
        drawStroke(page, line.map(([u, v]) => map.point([mark.x + u * mark.w, mark.y + v * h])), SIGN_WIDTH * mark.w * map.width, mark.color);
      }
    }
  }
  return doc.save();
}

export async function mergePdfs(files: Uint8Array[]): Promise<Uint8Array> {
  const out = await PDFDocument.create();
  for (const bytes of files) {
    const doc = await loadPdf(bytes);
    for (const page of await out.copyPages(doc, doc.getPageIndices())) out.addPage(page);
  }
  return out.save();
}

export async function imagesToPdf(images: Uint8Array[]): Promise<Uint8Array> {
  const out = await PDFDocument.create();
  for (const bytes of images) {
    let image;
    try {
      image = bytes[0] === 0x89 ? await out.embedPng(bytes) : await out.embedJpg(bytes);
    } catch { throw new PdfError('image'); }
    const [width, height] = image.width > image.height ? [842, 595] : [595, 842];
    const page = out.addPage([width, height]);
    const fit = image.scaleToFit(width, height);
    page.drawImage(image, { x: (width - fit.width) / 2, y: (height - fit.height) / 2, width: fit.width, height: fit.height });
  }
  return out.save();
}

const clauses: [string, string][] = [
  ['Parties and property', 'This agreement is made between the owner and the tenant for the flat described below. The property is let in good repair, with the fittings listed in the schedule.'],
  ['Term', 'The tenancy runs for eleven months from the first day of January and may be renewed by both parties in writing.'],
  ['Rent and deposit', 'The tenant shall pay a monthly rent of Rs 38,000 on or before the fifth day of each month by bank transfer. A refundable deposit of Rs 1,50,000 is held by the owner for the full term.'],
  ['Maintenance', 'Minor repairs up to Rs 2,000 are borne by the tenant. The owner covers structural work, plumbing and wiring, and shall attend to them within seven days of notice.'],
  ['Notice period', 'Either party may end this agreement by giving two months of written notice.'],
  ['Use of the property', 'The property is let for residential use only and may not be sublet without the written consent of the owner.'],
];

// A made-up document, so the app can be tried without a file.
export async function samplePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.TimesRoman);
  const bold = await doc.embedFont(StandardFonts.TimesRomanBold);
  const ink = rgb(0.08, 0.09, 0.12);
  const wrap = (text: string, width: number, size: number) => text.split(' ').reduce<string[]>((lines, word) => {
    const next = lines.length ? `${lines[lines.length - 1]} ${word}` : word;
    if (lines.length && regular.widthOfTextAtSize(next, size) <= width) lines[lines.length - 1] = next; else lines.push(word);
    return lines;
  }, []);
  for (const group of [[0, 1, 2, 3], [4, 5]]) {
    const page = doc.addPage([420, 744]);
    const write = (text: string, size: number, face = regular, x = 40) => page.drawText(text, { x, y, size, font: face, color: ink });
    let y = 676;
    if (group[0] === 0) { write('Rental agreement', 30, bold); y -= 24; write('Sample document', 13); y -= 48; }
    for (const c of group) {
      write(`${c + 1}. ${clauses[c][0]}`, 19, bold);
      y -= 26;
      for (const line of wrap(clauses[c][1], 340, 15)) { write(line, 15); y -= 22; }
      y -= 22;
    }
    if (group[0] === 0) continue;
    write('7. Signatures', 19, bold);
    y -= 26;
    for (const line of wrap('Signed by both parties, each having read and understood this agreement.', 340, 15)) { write(line, 15); y -= 22; }
    y -= 72;
    for (const [x, who] of [[40, 'Owner'], [230, 'Tenant']] as [number, string][]) {
      page.drawLine({ start: { x, y: y + 18 }, end: { x: x + 150, y: y + 18 }, thickness: 1, color: ink });
      write(who, 13, regular, x);
    }
  }
  return doc.save();
}

export function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '')} MB`;
}
