// Pagebrisk PDF scanner: pure image maths (no DOM), so it can be unit tested in Node.
// Images are {width, height, data} with RGBA bytes, like ImageData.

/** Luma of every pixel, 0-255. */
export function toGray(image) {
  const {width, height, data} = image;
  const gray = new Uint8Array(width * height);
  for (let i = 0, p = 0; p < gray.length; i += 4, p++) {
    gray[p] = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
  }
  return gray;
}

/** Otsu's threshold: the grey level that best splits the histogram into two classes. */
export function otsuThreshold(gray) {
  const histogram = new Uint32Array(256);
  for (const value of gray) histogram[value]++;
  const total = gray.length;
  let sum = 0;
  for (let level = 0; level < 256; level++) sum += level * histogram[level];
  let background = 0, backgroundSum = 0, best = 0, threshold = 127;
  for (let level = 0; level < 256; level++) {
    background += histogram[level];
    if (!background) continue;
    const foreground = total - background;
    if (!foreground) break;
    backgroundSum += level * histogram[level];
    const meanBack = backgroundSum / background;
    const meanFore = (sum - backgroundSum) / foreground;
    const between = background * foreground * (meanBack - meanFore) ** 2;
    if (between > best) { best = between; threshold = level; }
  }
  return threshold;
}

/**
 * Finds the paper in a small grey image: the largest bright region that does not
 * fill the whole frame, returned as four corners (top-left, top-right,
 * bottom-right, bottom-left) or null when nothing looks like a page.
 */
export function findDocument(gray, width, height, {minArea = 0.12, maxArea = 0.97} = {}) {
  const threshold = Math.min(otsuThreshold(gray) + 8, 250);
  const labels = new Int32Array(width * height).fill(-1);
  const stack = new Int32Array(width * height);
  let best = null;
  for (let start = 0; start < gray.length; start++) {
    if (labels[start] !== -1 || gray[start] <= threshold) continue;
    let top = 0, count = 0;
    let tl = start, tr = start, br = start, bl = start;
    let tlScore = Infinity, trScore = -Infinity, brScore = -Infinity, blScore = Infinity;
    let touchesAllEdges = 0;
    stack[top++] = start;
    labels[start] = start;
    while (top) {
      const index = stack[--top];
      count++;
      const x = index % width, y = (index - x) / width;
      if (x + y < tlScore) { tlScore = x + y; tl = index; }
      if (x + y > brScore) { brScore = x + y; br = index; }
      if (x - y > trScore) { trScore = x - y; tr = index; }
      if (x - y < blScore) { blScore = x - y; bl = index; }
      if (x === 0) touchesAllEdges |= 1;
      if (y === 0) touchesAllEdges |= 2;
      if (x === width - 1) touchesAllEdges |= 4;
      if (y === height - 1) touchesAllEdges |= 8;
      for (const next of [x > 0 ? index - 1 : -1, x < width - 1 ? index + 1 : -1, y > 0 ? index - width : -1, y < height - 1 ? index + width : -1]) {
        if (next >= 0 && labels[next] === -1 && gray[next] > threshold) {
          labels[next] = start;
          stack[top++] = next;
        }
      }
    }
    if (touchesAllEdges === 15) continue;
    if (!best || count > best.count) best = {count, corners: [tl, tr, br, bl]};
  }
  if (!best) return null;
  const corners = best.corners.map(index => ({x: index % width, y: Math.floor(index / width)}));
  const area = quadArea(corners);
  const frame = width * height;
  if (area < frame * minArea || area > frame * maxArea) return null;
  if (best.count < area * 0.8) return null;
  return corners;
}

/** Area of a quadrilateral (shoelace formula). */
export function quadArea(points) {
  let twice = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    twice += a.x * b.y - b.x * a.y;
  }
  return Math.abs(twice) / 2;
}

export function scaleQuad(points, factor) {
  return points.map(({x, y}) => ({x: x * factor, y: y * factor}));
}

/** Largest corner movement between two quads, as a share of `size`. */
export function quadDrift(a, b, size) {
  if (!a || !b) return Infinity;
  return Math.max(...a.map((point, i) => Math.hypot(point.x - b[i].x, point.y - b[i].y))) / size;
}

/** Output size of a flattened page: the average of opposite edge lengths. */
export function flatSize(quad, maxSide = 2000) {
  const length = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  let width = (length(quad[0], quad[1]) + length(quad[3], quad[2])) / 2;
  let height = (length(quad[0], quad[3]) + length(quad[1], quad[2])) / 2;
  const scale = Math.min(1, maxSide / Math.max(width, height));
  width = Math.max(1, Math.round(width * scale));
  height = Math.max(1, Math.round(height * scale));
  return {width, height};
}

/**
 * Homography that maps the unit rectangle (0..w, 0..h) onto `quad`.
 * Used to sample the photo for each pixel of the flattened page.
 */
export function rectToQuad(w, h, quad) {
  const [p0, p1, p2, p3] = quad;
  const dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, dx3 = p0.x - p1.x + p2.x - p3.x;
  const dy1 = p1.y - p2.y, dy2 = p3.y - p2.y, dy3 = p0.y - p1.y + p2.y - p3.y;
  let g = 0, hh = 0;
  if (dx3 !== 0 || dy3 !== 0) {
    const det = dx1 * dy2 - dx2 * dy1;
    g = (dx3 * dy2 - dx2 * dy3) / det;
    hh = (dx1 * dy3 - dx3 * dy1) / det;
  }
  const a = p1.x - p0.x + g * p1.x, b = p3.x - p0.x + hh * p3.x, c = p0.x;
  const d = p1.y - p0.y + g * p1.y, e = p3.y - p0.y + hh * p3.y, f = p0.y;
  return (x, y) => {
    const u = x / w, v = y / h;
    const z = g * u + hh * v + 1;
    return {x: (a * u + b * v + c) / z, y: (d * u + e * v + f) / z};
  };
}

/** Flattens the area inside `quad` of `source` into a straight rectangle. */
export function warp(source, quad, size = flatSize(quad)) {
  const {width, height} = size;
  const out = new Uint8ClampedArray(width * height * 4);
  const map = rectToQuad(width, height, quad);
  const sw = source.width, sh = source.height, src = source.data;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = map(x + 0.5, y + 0.5);
      const fx = Math.min(Math.max(p.x - 0.5, 0), sw - 1.001), fy = Math.min(Math.max(p.y - 0.5, 0), sh - 1.001);
      const x0 = fx | 0, y0 = fy | 0, tx = fx - x0, ty = fy - y0;
      const i00 = (y0 * sw + x0) * 4, i10 = i00 + 4, i01 = i00 + sw * 4, i11 = i01 + 4;
      const o = (y * width + x) * 4;
      for (let k = 0; k < 3; k++) {
        const top = src[i00 + k] + (src[i10 + k] - src[i00 + k]) * tx;
        const bottom = src[i01 + k] + (src[i11 + k] - src[i01 + k]) * tx;
        out[o + k] = top + (bottom - top) * ty;
      }
      out[o + 3] = 255;
    }
  }
  return {width, height, data: out};
}

export const FILTERS = Object.freeze([
  {id: 'auto', name: 'Auto'},
  {id: 'bw', name: 'Black & white'},
  {id: 'gray', name: 'Grey'},
  {id: 'original', name: 'Original'},
]);

/**
 * Cleans up a scan in place. Auto stretches contrast and whitens the paper;
 * Black & white thresholds against the local background so shadows drop out.
 */
export function applyFilter(image, filter) {
  const {width, height, data} = image;
  if (filter === 'original') return image;
  const gray = toGray(image);
  if (filter === 'gray') {
    for (let p = 0, i = 0; p < gray.length; p++, i += 4) data[i] = data[i + 1] = data[i + 2] = gray[p];
    return image;
  }
  if (filter === 'bw') {
    const background = boxBlur(gray, width, height, Math.max(8, Math.round(Math.min(width, height) / 40)));
    for (let p = 0, i = 0; p < gray.length; p++, i += 4) {
      const value = gray[p] < background[p] * 0.86 ? 0 : 255;
      data[i] = data[i + 1] = data[i + 2] = value;
    }
    return image;
  }
  return whiten(image, gray);
}

/**
 * The Auto look: paper becomes white and ink gets darker. Each colour is measured against the
 * paper's own, so cream paper or warm light does not turn yellow.
 */
function whiten(image, gray) {
  const {data} = image;
  const sorted = Uint8Array.from(gray).sort();
  const bright = Math.max(sorted[Math.floor(sorted.length * 0.8)], 1);
  const paper = [0, 0, 0];
  let pixels = 0;
  for (let p = 0, i = 0; p < gray.length; p++, i += 4) {
    if (gray[p] < bright) continue;
    for (let k = 0; k < 3; k++) paper[k] += data[i + k];
    pixels++;
  }
  // A page that is truly coloured, such as a poster, keeps its colour.
  const strongest = Math.max(...paper) / pixels;
  const white = paper.map(sum => Math.max(sum / pixels, strongest * 0.75, 1) * 0.97);
  // A page with little writing has almost no dark part, so its paper must not be taken for ink.
  const dark = sorted[Math.floor(sorted.length * 0.02)] / bright;
  const black = dark < 0.7 ? dark : 0.4;
  for (let i = 0; i < data.length; i += 4) {
    for (let k = 0; k < 3; k++) data[i + k] = (data[i + k] / white[k] - black) / (1 - black) * 255;
  }
  return image;
}

/** Mean of a (2r+1)² box around each pixel, via a summed-area table. */
export function boxBlur(gray, width, height, radius) {
  const table = new Float64Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += gray[y * width + x];
      table[(y + 1) * (width + 1) + x + 1] = table[y * (width + 1) + x + 1] + row;
    }
  }
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - radius), y1 = Math.min(height, y + radius + 1);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - radius), x1 = Math.min(width, x + radius + 1);
      const sum = table[y1 * (width + 1) + x1] - table[y0 * (width + 1) + x1] - table[y1 * (width + 1) + x0] + table[y0 * (width + 1) + x0];
      out[y * width + x] = sum / ((x1 - x0) * (y1 - y0));
    }
  }
  return out;
}

/** PDF page size in points for a scan: A4 width, keeping the scan's proportions. */
export function pageSize(width, height) {
  const a4Width = 595.28;
  const portrait = height >= width;
  const shortSide = a4Width;
  const longSide = shortSide * Math.max(width, height) / Math.min(width, height);
  return portrait ? {width: shortSide, height: longSide} : {width: longSide, height: shortSide};
}

/** A file name for a scan made at `date`. */
export function scanName(date) {
  const pad = value => String(value).padStart(2, '0');
  return 'Scan ' + date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) +
    ' ' + pad(date.getHours()) + '.' + pad(date.getMinutes()) + '.pdf';
}

/** Safari and every other browser on iPhone. They ask again after a refusal, as long as the person tapped something. */
export const asksAgain = userAgent => /AppleWebKit/.test(userAgent) && !/Chrome|Android/.test(userAgent);

/** How to turn the camera back on when the browser or phone will no longer ask. */
export function cameraSteps({userAgent, touch = false, installed = false, platform = ''}) {
  if (platform === 'android') return ['Open your phone’s Settings, then Apps.', 'Choose Pagebrisk PDF, then Permissions.', 'Set Camera to allow.'];
  if (platform === 'ios') return ['Open your phone’s Settings, then Apps.', 'Choose Pagebrisk PDF.', 'Turn on Camera.'];
  const other = ['Open this site’s settings from the address bar or the browser menu.', 'Set Camera to Allow.'];
  if (/iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && touch)) {
    if (/CriOS/.test(userAgent)) return ['Open your phone’s Settings, then Apps.', 'Choose Chrome.', 'Turn on Camera.'];
    if (/FxiOS|EdgiOS|OPiOS|OPT\//.test(userAgent)) return ['Open your phone’s Settings, then Apps.', 'Choose this browser.', 'Turn on Camera.'];
    if (installed) return ['Open your phone’s Settings, then Apps, then Safari.', 'Choose Camera.', 'Choose Ask or Allow.'];
    return ['Tap the button at the left of the address bar.', 'Choose Website Settings, then Camera.', 'Choose Ask or Allow.'];
  }
  if (/Firefox|SamsungBrowser|OPR\//.test(userAgent)) return other;
  if (/Android/.test(userAgent)) return ['Tap the three dots, then Site controls.', 'Choose Permissions, then Camera.', 'Choose Allow while visiting the site.'];
  if (/Chrome/.test(userAgent)) return ['Click the icon at the left of the address bar.', 'Turn on Camera.'];
  if (/Macintosh/.test(userAgent)) return ['In the menu bar, choose Safari, then Settings, then Websites.', 'Choose Camera.', 'Set this site to Ask or Allow.'];
  return other;
}
