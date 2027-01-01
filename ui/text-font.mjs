// Text drawing for stamps, page numbers and signatures. The PDF standard fonts only cover Western
// European text, so Hindi and the rupee sign come from the bundled Noto Sans Devanagari font.

const pieces = /[\u0900-\u097f\u200c\u200d]+|[^\u0900-\u097f\u200c\u200d]+/g;

/**
 * Fontkit picks one script for a whole line, so Hindi after an English word loses its joined letters.
 * This lays out each script on its own.
 */
export const shapeByScript = fontkit => ({
  create(bytes) {
    const font = fontkit.create(bytes);
    const layout = font.layout.bind(font);
    font.layout = (text, ...rest) => {
      const runs = (String(text).match(pieces) ?? ['']).map(piece => layout(piece, ...rest));
      return {glyphs: runs.flatMap(run => run.glyphs), positions: runs.flatMap(run => run.positions)};
    };
    return font;
  },
});

/**
 * Prepares fonts for the given texts. Throws when a character has no glyph in either font,
 * so a document is never marked with "????".
 */
export async function textWriter(lib, doc, texts, {fontName = 'Helvetica', loadFont = loadBundledFont} = {}) {
  const standard = await doc.embedFont(lib.StandardFonts[fontName]);
  const known = new Set(standard.getCharacterSet());
  const extra = new Set([...texts.join('')].filter(char => !known.has(char.codePointAt(0))));
  let fallback = null;
  if (extra.size) {
    const {fontkit, bytes} = await loadFont();
    doc.registerFontkit(shapeByScript(fontkit));
    fallback = await doc.embedFont(bytes, {subset: true});
    const covered = new Set(fallback.getCharacterSet());
    const missing = [...extra].filter(char => !covered.has(char.codePointAt(0)));
    if (missing.length) {
      throw Error('These characters cannot be printed on the page: ' + missing.slice(0, 8).join(' ') + '. Use English, Hindi or Western European letters.');
    }
  }
  const runs = text => {
    const list = [];
    for (const char of text) {
      const font = known.has(char.codePointAt(0)) ? standard : fallback;
      if (list.at(-1)?.font === font) list.at(-1).text += char;
      else list.push({font, text: char});
    }
    return list;
  };
  const width = (text, size) => runs(text).reduce((sum, run) => sum + run.font.widthOfTextAtSize(run.text, size), 0);
  /** Draws text starting at x, y in page space, turned by `angle` degrees. */
  const draw = (page, text, {x, y, size, angle = 0, ...style}) => {
    const turn = angle * Math.PI / 180;
    let along = 0;
    for (const run of runs(text)) {
      page.drawText(run.text, {...style, x: x + Math.cos(turn) * along, y: y + Math.sin(turn) * along, size, font: run.font, rotate: lib.degrees(angle)});
      along += run.font.widthOfTextAtSize(run.text, size);
    }
  };
  return {width, draw};
}

async function loadBundledFont() {
  const response = await fetch(new URL('./vendor/ocr/devanagari.woff', import.meta.url));
  if (!response.ok || !globalThis.fontkit) throw Error('The font for this text could not be loaded.');
  return {fontkit: globalThis.fontkit, bytes: await response.arrayBuffer()};
}
