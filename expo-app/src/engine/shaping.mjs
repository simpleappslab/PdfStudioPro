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
