// PDF Studio Pro: calculations for the continuous page view that need no browser.

export const POINT = 4 / 3; // CSS pixels in a point at 100%

/** CSS pixels per point for a zoom choice. `page` is {width, height} in points as shown. */
export function zoomScale(choice, page, view) {
  const fit = Math.max(.1, view.width / page.width);
  if (choice === 'fit') return Math.min(fit, 8);
  if (choice === 'page') return Math.max(.1, Math.min(fit, view.height / page.height));
  if (choice === 'auto') return Math.min(fit, POINT * 1.25);
  return Math.min(8, Math.max(.13, Number(choice) * POINT || POINT));
}
const STEPS = [.25, .33, .5, .67, .75, .9, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];
export function nextZoom(value, direction) {
  return direction > 0 ? STEPS.find(step => step > value * 1.01) ?? STEPS.at(-1) : STEPS.findLast(step => step < value * .99) ?? STEPS[0];
}

/** Device pixels per point for a canvas, kept under a pixel budget. */
export function renderScale(cssScale, ratio, page, budget = 16_000_000) {
  const wanted = cssScale * ratio;
  return Math.min(wanted, Math.sqrt(budget / (page.width * page.height)), 8000 / Math.max(page.width, page.height));
}

/** Index of the page that best matches the reading position. `tops` and `bottoms` are scroll offsets. */
export function currentPage(tops, bottoms, scrollTop, height) {
  const line = scrollTop + height * .38;
  let low = 0, high = tops.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (tops[middle] <= line) low = middle; else high = middle - 1;
  }
  return bottoms[low] < line && low + 1 < tops.length && tops[low + 1] - line < line - bottoms[low] ? low + 1 : low;
}

const fold = text => {
  const lower = text.toLowerCase();
  return lower.length === text.length ? lower : [...text].map(char => char.toLowerCase().length === char.length ? char.toLowerCase() : char).join('');
};
/** Page text with a way back from an offset to the text item it came from. */
export function indexText(items) {
  let text = '';
  const starts = [];
  for (const item of items) {
    if (item.str === undefined) continue;
    starts.push(text.length);
    text += item.str + (item.hasEOL && !/-$/.test(item.str) ? ' ' : '');
  }
  return {text: fold(text), starts, lengths: items.filter(item => item.str !== undefined).map(item => item.str.length)};
}
/** Every match as a list of [item, from, to] pieces. */
export function findMatches({text, starts, lengths}, query, limit = 5000) {
  const needle = fold(query.trim()).replace(/\s+/g, ' ');
  if (!needle) return [];
  const matches = [];
  const pattern = new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+'), 'g');
  for (let found; matches.length < limit && (found = pattern.exec(text));) {
    const end = found.index + found[0].length;
    const pieces = [];
    let low = 0, high = starts.length - 1;
    while (low < high) { const middle = (low + high + 1) >> 1; if (starts[middle] <= found.index) low = middle; else high = middle - 1; }
    for (let i = low; i < starts.length && starts[i] < end; i++) {
      const from = Math.max(0, found.index - starts[i]), to = Math.min(lengths[i], end - starts[i]);
      if (to > from) pieces.push([i, from, to]);
    }
    if (pieces.length) matches.push(pieces);
  }
  return matches;
}

/** Joins rectangles [x, y, w, h] that sit on the same line, so a highlight is one bar per line. */
export function mergeRects(rects) {
  const lines = [];
  for (const [x, y, w, h] of rects.filter(rect => rect[2] > .5 && rect[3] > .5).sort((a, b) => a[1] + a[3] / 2 - b[1] - b[3] / 2 || a[0] - b[0])) {
    const line = lines.find(item => Math.abs(item[1] + item[3] / 2 - y - h / 2) < Math.min(item[3], h) * .5 && x <= item[0] + item[2] + h * 1.5 && x + w >= item[0] - h * 1.5);
    if (line) {
      const right = Math.max(line[0] + line[2], x + w), bottom = Math.max(line[1] + line[3], y + h);
      line[0] = Math.min(line[0], x); line[1] = Math.min(line[1], y);
      line[2] = right - line[0]; line[3] = bottom - line[1];
    } else lines.push([x, y, w, h]);
  }
  return lines;
}
