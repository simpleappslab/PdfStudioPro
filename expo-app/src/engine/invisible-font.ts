import * as pdfLib from 'pdf-lib';

const {PDFNumber, PDFHexString, PDFOperator} = pdfLib;
/** Every character is this wide, as a share of the font size. */
const ADVANCE = 0.5;

const unicodeMap = `/CIDInit /ProcSet findresource begin
12 dict begin
begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def
/CMapName /Adobe-Identity-UCS def
/CMapType 2 def
1 begincodespacerange
<0000> <FFFF>
endcodespacerange
1 beginbfrange
<0000> <FFFF> <0000>
endbfrange
endcmap
CMapName currentdict /CMap defineresource pop
end
end`;

/**
 * Adds a font whose codes are the characters themselves. Words written with it copy and search exactly
 * as they were read. The file can be any font with one empty glyph, because nothing is drawn. A normal Hindi font stores shapes instead, which come back out in the wrong order.
 */
export function addInvisibleFont(doc: pdfLib.PDFDocument, file: Uint8Array) {
  const {context} = doc;
  const descriptor = context.register(context.obj({
    Type: 'FontDescriptor', FontName: 'PDFStudioInvisible', Flags: 4, FontBBox: [0, 0, 1000 * ADVANCE, 1000],
    ItalicAngle: 0, Ascent: 1000, Descent: -1, CapHeight: 1000, StemV: 80,
    FontFile2: context.register(context.flateStream(file, {Length1: file.length})),
  }));
  const shapes = context.register(context.obj({
    Type: 'Font', Subtype: 'CIDFontType2', BaseFont: 'PDFStudioInvisible', FontDescriptor: descriptor, DW: 1000 * ADVANCE,
    CIDSystemInfo: {Registry: pdfLib.PDFString.of('Adobe'), Ordering: pdfLib.PDFString.of('Identity'), Supplement: 0},
    CIDToGIDMap: context.register(context.flateStream(new Uint8Array(0x20000))),
  }));
  return context.register(context.obj({
    Type: 'Font', Subtype: 'Type0', BaseFont: 'PDFStudioInvisible', Encoding: 'Identity-H',
    DescendantFonts: [shapes], ToUnicode: context.register(context.flateStream(unicodeMap)),
  }));
}

const hex = (text: string) => Array.from({length: text.length}, (_, i) => text.charCodeAt(i).toString(16).padStart(4, '0')).join('');

/** Drawing steps that put one word in a box without painting anything. */
export function invisibleWord(key: pdfLib.PDFName, text: string, {x, y, width, height, angle}: {x: number; y: number; width: number; height: number; angle: number}) {
  const turn = angle * Math.PI / 180;
  const squeeze = 100 * width / (text.length * ADVANCE * height);
  return [
    pdfLib.pushGraphicsState(), pdfLib.beginText(),
    PDFOperator.of('Tf' as any, [key, PDFNumber.of(height)]),
    PDFOperator.of('Tr' as any, [PDFNumber.of(3)]), PDFOperator.of('Tz' as any, [PDFNumber.of(squeeze)]),
    PDFOperator.of('Tm' as any, [Math.cos(turn), Math.sin(turn), -Math.sin(turn), Math.cos(turn), x, y].map(value => PDFNumber.of(value))),
    // A trailing space keeps words apart when the text is copied.
    PDFOperator.of('Tj' as any, [PDFHexString.of(hex(text + ' '))]),
    pdfLib.endText(), pdfLib.popGraphicsState(),
  ];
}
