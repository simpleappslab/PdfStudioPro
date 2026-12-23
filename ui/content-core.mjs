// PDF Studio Pro: reads a page's content stream well enough to find each piece of text and each
// image, and rewrites only the operators that draw them. Everything else on the page is untouched.

const MAX_CONTENT = 6_000_000;
const IDENTITY = [1, 0, 0, 1, 0, 0];

/** The matrix that applies `a` first and then `b` (PDF row-vector order). */
export function multiply(a, b) {
  return [
    a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3],
    a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
    a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5],
  ];
}
export function invert(m) {
  const d = m[0] * m[3] - m[1] * m[2];
  if (!Number.isFinite(d) || Math.abs(d) < 1e-12) return null;
  return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d,
    (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d];
}
const num = value => {
  const text = (Math.round(value * 1e5) / 1e5).toFixed(5).replace(/\.?0+$/, '');
  return text === '-0' || text === '' ? '0' : text;
};

// ---- Tokens ---------------------------------------------------------------

const WHITE = /[\0\t\n\f\r ]/;
const DELIMITER = /[\0\t\n\f\r ()<>[\]{}/%]/;
const ESCAPES = {n: '\n', r: '\r', t: '\t', b: '\b', f: '\f'};

/** Splits a content stream (as a latin-1 string) into operations with their source range. */
export function* operations(source) {
  const length = source.length;
  let at = 0;
  let operands = [];
  let start = -1;
  const stack = [];
  const push = value => (stack.length ? stack.at(-1) : operands).push(value);

  while (at < length) {
    const char = source[at];
    if (WHITE.test(char)) { at++; continue; }
    if (char === '%') {
      while (at < length && source[at] !== '\n' && source[at] !== '\r') at++;
      continue;
    }
    if (start < 0) start = at;
    if (char === '(') {
      let depth = 1, value = '';
      at++;
      while (at < length && depth) {
        const c = source[at++];
        if (c === '\\') {
          const next = source[at++];
          if (next >= '0' && next <= '7') {
            let octal = next;
            while (octal.length < 3 && source[at] >= '0' && source[at] <= '7') octal += source[at++];
            value += String.fromCharCode(parseInt(octal, 8) & 255);
          } else if (next === '\r') { if (source[at] === '\n') at++; }
          else if (next !== '\n') value += ESCAPES[next] ?? next ?? '';
        } else if (c === '(') { depth++; value += c; }
        else if (c === ')') { if (--depth) value += c; }
        else value += c;
      }
      push({bytes: value});
    } else if (char === '<' && source[at + 1] === '<') {
      at += 2;
      stack.push([]);
    } else if (char === '>' && source[at + 1] === '>') {
      at += 2;
      const items = stack.pop();
      push({dict: items});
    } else if (char === '<') {
      const end = source.indexOf('>', at);
      if (end < 0) return;
      let hex = source.slice(at + 1, end).replace(/[^0-9a-f]/gi, '');
      if (hex.length % 2) hex += '0';
      let value = '';
      for (let i = 0; i < hex.length; i += 2) value += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
      push({bytes: value});
      at = end + 1;
    } else if (char === '[') { stack.push([]); at++; }
    else if (char === ']') { const items = stack.pop(); at++; push({array: items || []}); }
    else if (char === '/') {
      let end = at + 1;
      while (end < length && !DELIMITER.test(source[end])) end++;
      push({name: source.slice(at + 1, end).replace(/#([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))});
      at = end;
    } else if (char === ')' || char === '>' || char === '{' || char === '}') at++;
    else {
      let end = at;
      while (end < length && !DELIMITER.test(source[end])) end++;
      const word = source.slice(at, end);
      at = end;
      const value = /^[-+.\d]/.test(word) ? Number.parseFloat(word) : NaN;
      if (!Number.isNaN(value)) { push(value); continue; }
      if (word === 'true' || word === 'false' || word === 'null') { push({word}); continue; }
      if (stack.length) continue;
      if (word === 'BI') {
        // Skip inline image data: it ends at EI surrounded by white space.
        const data = /\bID[\0\t\n\f\r ]/g;
        data.lastIndex = at;
        const begin = data.exec(source);
        const finish = /[\0\t\n\f\r ]EI(?=[\0\t\n\f\r ]|$)/g;
        finish.lastIndex = begin ? data.lastIndex : at;
        const found = finish.exec(source);
        at = found ? finish.lastIndex : length;
      }
      yield {op: word, operands, start, end: at};
      operands = [];
      start = -1;
    }
  }
}

// ---- Character decoding ---------------------------------------------------

const WIN_HIGH = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';
const winChar = code => code >= 128 && code < 160 ? WIN_HIGH[code - 128] : String.fromCharCode(code);
const MAC_HIGH = 'ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü†°¢£§•¶ß®©™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø¿¡¬√ƒ≈∆«»…\u00a0ÀÃÕŒœ–—“”‘’÷◊ÿŸ⁄€‹›ﬁﬂ‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔ\uf8ffÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇ';
const macChar = code => code >= 128 ? MAC_HIGH[code - 128] : String.fromCharCode(code);

const GLYPHS = {};
for (const entry of ('space= exclam=! quotedbl=" numbersign=# dollar=$ percent=% ampersand=& quotesingle=\' parenleft=( parenright=) asterisk=* plus=+ comma=, hyphen=- period=. slash=/ ' +
  'zero=0 one=1 two=2 three=3 four=4 five=5 six=6 seven=7 eight=8 nine=9 colon=: semicolon=; less=< equal== greater=> question=? at=@ bracketleft=[ backslash=\\ bracketright=] asciicircum=^ underscore=_ grave=` braceleft={ bar=| braceright=} asciitilde=~ ' +
  'exclamdown=¡ cent=¢ sterling=£ currency=¤ yen=¥ brokenbar=¦ section=§ dieresis=¨ copyright=© ordfeminine=ª guillemotleft=« logicalnot=¬ registered=® macron=¯ degree=° plusminus=± acute=´ mu=µ paragraph=¶ periodcentered=· cedilla=¸ ordmasculine=º guillemotright=» onequarter=¼ onehalf=½ threequarters=¾ questiondown=¿ ' +
  'AE=Æ Eth=Ð Oslash=Ø Thorn=Þ germandbls=ß ae=æ eth=ð oslash=ø thorn=þ OE=Œ oe=œ Lslash=Ł lslash=ł dotlessi=ı multiply=× divide=÷ ' +
  'Euro=€ quotesinglbase=‚ florin=ƒ quotedblbase=„ ellipsis=… dagger=† daggerdbl=‡ circumflex=ˆ perthousand=‰ guilsinglleft=‹ quoteleft=‘ quoteright=’ quotedblleft=“ quotedblright=” bullet=• endash=– emdash=— tilde=˜ trademark=™ guilsinglright=› fraction=⁄ minus=− fi=ﬁ fl=ﬂ ff=ﬀ ffi=ﬃ ffl=ﬄ').split(' ')) {
  const cut = entry.indexOf('=');
  GLYPHS[entry.slice(0, cut)] = entry.slice(cut + 1) || ' ';
}
const ACCENTS = {grave: '\u0300', acute: '\u0301', circumflex: '\u0302', tilde: '\u0303', dieresis: '\u0308', ring: '\u030a', cedilla: '\u0327', caron: '\u030c', macron: '\u0304', ogonek: '\u0328', breve: '\u0306', dotaccent: '\u0307', hungarumlaut: '\u030b'};

/** Unicode text for an Adobe glyph name, or '' when it is not known. */
export function glyphText(name) {
  if (GLYPHS[name]) return GLYPHS[name];
  if (/^[A-Za-z]$/.test(name)) return name;
  let match = /^uni([0-9A-F]{4})$/.exec(name) || /^u([0-9A-F]{4,6})$/.exec(name);
  if (match) return String.fromCodePoint(parseInt(match[1], 16));
  match = /^([A-Za-z])([a-z]+)$/.exec(name);
  if (match && ACCENTS[match[2]]) return (match[1] + ACCENTS[match[2]]).normalize('NFC');
  const base = name.split('.')[0];
  return base && base !== name ? glyphText(base) : '';
}

const utf16 = hex => {
  let text = '';
  for (let i = 0; i + 3 < hex.length; i += 4) text += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16));
  return text;
};

/** Reads a ToUnicode CMap into a Map of character code to text. */
export function parseToUnicode(source) {
  const map = new Map();
  let bytes = 0;
  const space = /begincodespacerange\s*<([0-9a-f]+)>/i.exec(source);
  if (space) bytes = space[1].length / 2;
  for (const [, body] of source.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const [, code, value] of body.matchAll(/<\s*([0-9a-f]+)\s*>\s*<\s*([0-9a-f\s]*)>/gi)) {
      map.set(parseInt(code, 16), utf16(value.replace(/\s/g, '')));
    }
  }
  for (const [, body] of source.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const [, low, high, single, list] of body.matchAll(/<\s*([0-9a-f]+)\s*>\s*<\s*([0-9a-f]+)\s*>\s*(?:<\s*([0-9a-f\s]+)>|\[([^\]]*)\])/gi)) {
      const first = parseInt(low, 16);
      const last = Math.min(parseInt(high, 16), first + 65535);
      if (single) {
        const text = utf16(single.replace(/\s/g, ''));
        const tail = text.charCodeAt(text.length - 1);
        for (let code = first; code <= last; code++) map.set(code, text.slice(0, -1) + String.fromCharCode(tail + code - first));
      } else {
        [...list.matchAll(/<\s*([0-9a-f\s]*)>/gi)].forEach(([, value], index) => {
          if (first + index <= last) map.set(first + index, utf16(value.replace(/\s/g, '')));
        });
      }
    }
  }
  return {map, bytes};
}

// ---- Fonts ----------------------------------------------------------------

const latin1 = bytes => {
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return text;
};
function streamText(lib, stream) {
  if (stream instanceof lib.PDFRawStream) return latin1(lib.decodePDFRawStream(stream).decode());
  if (stream instanceof lib.PDFContentStream) return latin1(stream.getUnencodedContents());
  return null;
}

const STANDARD = [
  [/^(?:Courier|CourierNew)/i, 'Courier'], [/^(?:Times|TimesNewRoman)/i, 'Times'], [/^(?:Helvetica|Arial)/i, 'Helvetica'],
];
function standardKey(family, bold, italic) {
  if (family === 'Times') return bold ? (italic ? 'TimesRomanBoldItalic' : 'TimesRomanBold') : italic ? 'TimesRomanItalic' : 'TimesRoman';
  return family + (bold ? 'Bold' : '') + (italic ? 'Oblique' : '');
}
export {standardKey};

/** Guesses family, weight and slant from a font's name and descriptor flags. */
export function fontStyle(name, flags = 0) {
  const plain = name.replace(/^[A-Z]{6}\+/, '');
  const mono = Boolean(flags & 1) || /cour|mono|consol|menlo|typewriter|cmtt|code/i.test(plain);
  const sans = /sans|arial|helvet|calibri|verdana|tahoma|inter|roboto|segoe|gothic|open|lato/i.test(plain);
  const serif = !sans && (Boolean(flags & 2) || /times|serif|roman|georgia|garamond|cambria|palatino|minion|bookman|century|cmr|cmb|cmti|song|ming/i.test(plain));
  return {
    family: mono ? 'Courier' : serif ? 'Times' : 'Helvetica',
    bold: /bold|black|heavy|semibold|demi|cmbx/i.test(plain) || Boolean(flags & 262144),
    italic: /italic|oblique|cmti|slant/i.test(plain) || Boolean(flags & 64),
  };
}

const standardMetrics = new Map();
async function standardWidths(lib, key) {
  if (!standardMetrics.has(key)) {
    const doc = await lib.PDFDocument.create();
    const font = await doc.embedFont(lib.StandardFonts[key]);
    const widths = new Map();
    for (let code = 32; code < 256; code++) {
      try { widths.set(code, font.widthOfTextAtSize(winChar(code), 1000)); } catch { /* not in the font */ }
    }
    standardMetrics.set(key, widths);
  }
  return standardMetrics.get(key);
}

async function readFont(lib, dict) {
  const {PDFName, PDFDict, PDFArray, PDFNumber} = lib;
  const get = (node, key) => node?.lookup(PDFName.of(key));
  const nameOf = value => value instanceof PDFName ? value.decodeText() : '';
  const subtype = nameOf(get(dict, 'Subtype'));
  const baseFont = nameOf(get(dict, 'BaseFont'));
  const font = {name: baseFont, subset: /^[A-Z]{6}\+/.test(baseFont), supported: true, bytes: 1, widths: new Map(), missing: 0, codes: new Map(), used: new Set()};
  let unicode = null;
  const cmap = get(dict, 'ToUnicode');
  if (cmap && !(cmap instanceof PDFName)) {
    try { unicode = parseToUnicode(streamText(lib, cmap) || ''); } catch { unicode = null; }
  }

  if (subtype === 'Type0') {
    const descendant = get(dict, 'DescendantFonts')?.lookup(0);
    const encoding = get(dict, 'Encoding');
    font.bytes = 2;
    if (!(descendant instanceof PDFDict) || nameOf(encoding) !== 'Identity-H') font.supported = false;
    const descriptor = get(descendant, 'FontDescriptor');
    font.style = fontStyle(baseFont, get(descriptor, 'Flags')?.asNumber?.() || 0);
    font.missing = get(descendant, 'DW')?.asNumber?.() ?? 1000;
    const widths = get(descendant, 'W');
    if (widths instanceof PDFArray) {
      for (let i = 0; i < widths.size();) {
        const first = widths.lookup(i)?.asNumber?.();
        const second = widths.lookup(i + 1);
        if (second instanceof PDFArray) {
          for (let k = 0; k < second.size(); k++) font.widths.set(first + k, second.lookup(k)?.asNumber?.() || 0);
          i += 2;
        } else {
          const last = second?.asNumber?.() ?? first;
          const width = widths.lookup(i + 2)?.asNumber?.() || 0;
          for (let code = first; code <= Math.min(last, first + 65535); code++) font.widths.set(code, width);
          i += 3;
        }
      }
    }
    if (unicode) font.codes = unicode.map;
  } else if (subtype === 'Type3') {
    font.supported = false;
    font.style = fontStyle(baseFont || 'Type3');
    const matrix = get(dict, 'FontMatrix');
    const unit = matrix instanceof PDFArray ? matrix.lookup(0)?.asNumber?.() || .001 : .001;
    const first = get(dict, 'FirstChar')?.asNumber?.() || 0;
    const widths = get(dict, 'Widths');
    if (widths instanceof PDFArray) for (let i = 0; i < widths.size(); i++) font.widths.set(first + i, (widths.lookup(i)?.asNumber?.() || 0) * unit * 1000);
    if (unicode) font.codes = unicode.map;
  } else {
    const descriptor = get(dict, 'FontDescriptor');
    const flags = get(descriptor, 'Flags')?.asNumber?.() || 0;
    font.style = fontStyle(baseFont, flags);
    const encoding = get(dict, 'Encoding');
    const base = encoding instanceof PDFDict ? nameOf(get(encoding, 'BaseEncoding')) : nameOf(encoding);
    const symbolic = Boolean(flags & 4) && !base;
    const charFor = base === 'MacRomanEncoding' ? macChar : winChar;
    if (/^(?:Symbol|ZapfDingbats)/.test(baseFont)) font.supported = false;
    if (!symbolic || unicode === null) for (let code = 32; code < 256; code++) font.codes.set(code, charFor(code));
    if (!base || base === 'StandardEncoding') { font.codes.set(39, '’'); font.codes.set(96, '‘'); }
    const differences = encoding instanceof PDFDict ? get(encoding, 'Differences') : null;
    if (differences instanceof PDFArray) {
      let code = 0;
      for (let i = 0; i < differences.size(); i++) {
        const entry = differences.lookup(i);
        if (entry instanceof PDFNumber) code = entry.asNumber();
        else if (entry instanceof PDFName) {
          const text = glyphText(entry.decodeText());
          if (text) font.codes.set(code, text); else font.codes.delete(code);
          code++;
        }
      }
    }
    if (unicode) for (const [code, text] of unicode.map) font.codes.set(code, text);
    font.unicode = unicode?.map;
    const widths = get(dict, 'Widths');
    if (widths instanceof PDFArray) {
      const first = get(dict, 'FirstChar')?.asNumber?.() || 0;
      for (let i = 0; i < widths.size(); i++) font.widths.set(first + i, widths.lookup(i)?.asNumber?.() || 0);
      font.missing = get(descriptor, 'MissingWidth')?.asNumber?.() || 0;
    } else {
      const family = STANDARD.find(([pattern]) => pattern.test(baseFont))?.[1] || font.style.family;
      const standard = await standardWidths(lib, standardKey(family, font.style.bold, font.style.italic));
      for (const [code, text] of font.codes) {
        const direct = [...standard.keys()].find(key => winChar(key) === text);
        if (direct !== undefined) font.widths.set(code, standard.get(direct));
      }
    }
  }
  return font;
}

/** Codes for `text` in the original font, or null when any character has no glyph there. */
export function encodeWith(font, text) {
  if (!font?.supported) return null;
  if (!font.reverse) {
    font.reverse = new Map();
    for (const [code, value] of font.codes) {
      if (!value) continue;
      // A subset font only holds the glyphs the document used.
      const present = !font.subset || font.used.has(code) || (font.unicode ? font.unicode.has(code) : font.bytes === 2);
      if (!present || (font.bytes === 1 && font.widths.size && !font.widths.get(code) && !font.used.has(code))) continue;
      if (!font.reverse.has(value) || font.used.has(code)) font.reverse.set(value, code);
    }
  }
  const codes = [];
  for (const char of text) {
    const code = font.reverse.get(char) ?? (char === ' ' ? font.reverse.get('\u00a0') : undefined);
    if (code === undefined) return null;
    codes.push(code);
  }
  return codes;
}
const codesToHex = (codes, bytes) => '<' + codes.map(code => code.toString(16).padStart(bytes * 2, '0')).join('') + '>';
const codeWidth = (font, code) => font.widths.get(code) ?? font.missing;

// ---- Reading a page -------------------------------------------------------

function pageSource(lib, page) {
  const contents = page.node.Contents();
  if (!contents) return '';
  const streams = contents instanceof lib.PDFArray
    ? Array.from({length: contents.size()}, (_, index) => contents.lookup(index)) : [contents];
  const parts = streams.map(stream => streamText(lib, stream));
  if (parts.some(part => part === null)) throw Error('This page uses a format that cannot be edited here.');
  const source = parts.join('\n');
  if (source.length > MAX_CONTENT) throw Error('This page is too complex to edit in place.');
  return source;
}

const COLOR_OPS = new Set(['g', 'rg', 'k', 'sc', 'scn', 'cs']);
const hex2 = value => Math.round(Math.max(0, Math.min(1, value)) * 255).toString(16).padStart(2, '0');
function colorHex(space, values) {
  const v = values.filter(Number.isFinite);
  if (space === 'g' || v.length === 1 && space !== 'pattern') return '#' + hex2(v[0]).repeat(3);
  if (v.length === 3) return '#' + v.map(hex2).join('');
  if (v.length === 4) return '#' + v.slice(0, 3).map(part => hex2((1 - part) * (1 - v[3]))).join('');
  return '#000000';
}

/** Finds every run of text and every image drawn directly on the page. */
export async function readPage(lib, page) {
  const {PDFName, PDFDict} = lib;
  const source = pageSource(lib, page);
  const resources = page.node.Resources();
  const fontDicts = resources?.lookup(PDFName.of('Font'));
  const xobjects = resources?.lookup(PDFName.of('XObject'));
  const fonts = new Map();
  const loadFont = async name => {
    if (!fonts.has(name)) {
      const dict = fontDicts instanceof PDFDict ? fontDicts.lookup(PDFName.of(name)) : null;
      fonts.set(name, dict instanceof PDFDict ? await readFont(lib, dict) : null);
    }
    return fonts.get(name);
  };

  let state = {ctm: IDENTITY, font: null, fontName: '', size: 0, charSpace: 0, wordSpace: 0, scale: 1, leading: 0, rise: 0, render: 0, color: '#000000', colorOps: '0 g'};
  const saved = [];
  let tm = IDENTITY, tlm = IDENTITY;
  const runs = [], images = [];
  let nested = false;

  const show = (parts, op) => {
    const before = tm;
    let advance = 0, text = '', known = true;
    const {font} = state;
    for (const part of parts) {
      if (typeof part === 'number') {
        advance -= part / 1000 * state.size * state.scale;
        if (part < -180 && text && !text.endsWith(' ')) text += ' ';
        continue;
      }
      if (part?.bytes === undefined || !font) continue;
      for (let i = 0; i + font.bytes <= part.bytes.length; i += font.bytes) {
        const code = font.bytes === 2 ? part.bytes.charCodeAt(i) * 256 + part.bytes.charCodeAt(i + 1) : part.bytes.charCodeAt(i);
        const value = font.codes.get(code);
        font.used.add(code);
        if (value === undefined) known = false; else text += value;
        const space = font.bytes === 1 && code === 32 ? state.wordSpace : 0;
        advance += (codeWidth(font, code) / 1000 * state.size + state.charSpace + space) * state.scale;
      }
    }
    tm = multiply([1, 0, 0, 1, advance, 0], tm);
    if (!font) return;
    const matrix = multiply([1, 0, 0, 1, 0, state.rise], multiply(before, state.ctm));
    const unit = Math.hypot(matrix[0], matrix[1]) * state.scale || 1;
    const vertical = Math.hypot(matrix[2], matrix[3]);
    runs.push({
      start: op.start, end: op.end, op: op.op, operands: op.operands, text: text.replace(/[\0-\x1f]/g, ''), known, font, fontName: state.fontName,
      tfs: state.size, size: Math.abs(state.size) * vertical, x: matrix[4], y: matrix[5],
      angle: Math.atan2(matrix[1] * Math.sign(state.size || 1), matrix[0] * Math.sign(state.size || 1)),
      width: Math.abs(advance) * Math.hypot(matrix[0], matrix[1]), advance, unit,
      color: state.color, colorOps: state.colorOps, render: state.render,
      charSpace: state.charSpace, wordSpace: state.wordSpace, scale: state.scale,
      tm: before, tlm, ctm: state.ctm,
    });
  };

  for (const op of operations(source)) {
    const o = op.operands;
    switch (op.op) {
      case 'q': saved.push(state); state = {...state}; break;
      case 'Q': if (saved.length) state = saved.pop(); break;
      case 'cm': if (o.length === 6) state = {...state, ctm: multiply(o, state.ctm)}; break;
      case 'BT': tm = tlm = IDENTITY; break;
      case 'Tf': state = {...state, fontName: o[0]?.name || '', font: await loadFont(o[0]?.name || ''), size: o[1] || 0}; break;
      case 'Tc': state = {...state, charSpace: o[0] || 0}; break;
      case 'Tw': state = {...state, wordSpace: o[0] || 0}; break;
      case 'Tz': state = {...state, scale: (o[0] ?? 100) / 100}; break;
      case 'TL': state = {...state, leading: o[0] || 0}; break;
      case 'Ts': state = {...state, rise: o[0] || 0}; break;
      case 'Tr': state = {...state, render: o[0] || 0}; break;
      case 'TD': state = {...state, leading: -(o[1] || 0)}; // falls through
      case 'Td': tm = tlm = multiply([1, 0, 0, 1, o[0] || 0, o[1] || 0], tlm); break;
      case 'Tm': if (o.length === 6) tm = tlm = o.slice(); break;
      case 'T*': tm = tlm = multiply([1, 0, 0, 1, 0, -state.leading], tlm); break;
      case 'Tj': show(o, op); break;
      case 'TJ': show(o[0]?.array || [], op); break;
      case '"': state = {...state, wordSpace: o[0] || 0, charSpace: o[1] || 0}; // falls through
      case "'": tm = tlm = multiply([1, 0, 0, 1, 0, -state.leading], tlm); show(o.slice(-1), op); break;
      case 'gs': {
        const entry = resources?.lookup(PDFName.of('ExtGState'))?.lookup?.(PDFName.of(o[0]?.name || ''));
        const setting = entry instanceof PDFDict ? entry.lookup(PDFName.of('Font')) : null;
        if (setting) state = {...state, font: null};
        break;
      }
      case 'Do': {
        const target = xobjects instanceof PDFDict ? xobjects.lookup(PDFName.of(o[0]?.name || '')) : null;
        const kind = target?.dict?.lookup(PDFName.of('Subtype'))?.decodeText?.();
        if (kind === 'Image') {
          const [a, b, c, d, e, f] = state.ctm;
          const xs = [e, e + a, e + c, e + a + c], ys = [f, f + b, f + d, f + b + d];
          images.push({start: op.start, end: op.end, name: o[0].name, ctm: state.ctm,
            box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]});
        } else if (kind === 'Form') nested = true;
        break;
      }
      default:
        if (COLOR_OPS.has(op.op)) {
          const raw = source.slice(op.start, op.end);
          const keep = op.op === 'sc' || op.op === 'scn' ? state.colorOps.split('\n').filter(line => /\bcs$/.test(line)).join('\n') + '\n' : '';
          state = {...state, colorOps: (keep + raw).trim(), color: op.op === 'cs' ? '#000000' : colorHex(op.op, o)};
        }
    }
  }
  return {source, runs, images, fonts, nested};
}

/** Joins runs that sit on the same baseline into lines of text a person would recognise. */
export function groupLines(runs) {
  const lines = [];
  let line = null;
  runs.forEach((run, index) => {
    if (run.render === 3 || !run.size || !run.width || run.size < 1) return;
    const cos = Math.cos(run.angle), sin = Math.sin(run.angle);
    if (line) {
      const dx = run.x - line.endX, dy = run.y - line.endY;
      const along = dx * cos + dy * sin, across = Math.abs(-dx * sin + dy * cos);
      const near = Math.abs(run.angle - line.angle) < .01 && across < line.size * .2 &&
        along > -line.size * .35 && along < line.size * 1.1 && Math.max(run.size, line.size) / Math.min(run.size, line.size) < 1.6;
      if (near) {
        if (along > line.size * .16 && !line.text.endsWith(' ') && !run.text.startsWith(' ')) line.text += ' ';
        line.text += run.text;
        line.runs.push(index);
        line.width += along + run.width;
        line.known &&= run.known;
        line.endX = run.x + run.width * cos;
        line.endY = run.y + run.width * sin;
        return;
      }
    }
    line = {runs: [index], text: run.text, x: run.x, y: run.y, size: run.size, angle: run.angle, width: run.width, color: run.color,
      font: run.font, known: run.known, endX: run.x + run.width * cos, endY: run.y + run.width * sin};
    lines.push(line);
  });
  return lines.filter(item => item.text.trim() || !item.known).map((item, id) => ({...item, id, text: item.text.trimEnd()}));
}

// ---- Rewriting ------------------------------------------------------------

/** What stands in for a removed show operator so that later text keeps its place. */
function gap(run, advance = run.advance) {
  const lead = run.op === "'" ? 'T*\n' : run.op === '"' ? num(run.wordSpace) + ' Tw ' + num(run.charSpace) + ' Tc T*\n' : '';
  const shift = run.tfs && run.scale ? -advance * 1000 / (run.tfs * run.scale) : 0;
  return {lead, move: Math.abs(shift) > .001 ? '[' + num(shift) + '] TJ' : ''};
}

function dropOldStreams(lib, doc, page) {
  const key = lib.PDFName.of('Contents');
  const value = page.node.get(key);
  const refs = value instanceof lib.PDFRef ? [value] : [];
  const list = page.node.lookup(key);
  if (list instanceof lib.PDFArray) refs.push(...list.asArray().filter(item => item instanceof lib.PDFRef));
  const shared = new Set();
  for (const other of doc.getPages()) {
    if (other.node === page.node) continue;
    const entry = other.node.get(key);
    if (entry instanceof lib.PDFRef) shared.add(entry);
    const array = other.node.lookup(key);
    if (array instanceof lib.PDFArray) for (const item of array.asArray()) shared.add(item);
  }
  return () => { for (const ref of refs) if (!shared.has(ref)) doc.context.delete(ref); };
}

/** Applies [{start, end, text}] to the page's content and replaces its stream. */
function writeSource(lib, doc, page, source, edits) {
  let next = source;
  for (const edit of edits.slice().sort((a, b) => b.start - a.start)) {
    next = next.slice(0, edit.start) + edit.text + next.slice(edit.end);
  }
  const cleanup = dropOldStreams(lib, doc, page);
  const bytes = Uint8Array.from(next, char => char.charCodeAt(0));
  const ref = doc.context.register(doc.context.flateStream(bytes));
  page.node.set(lib.PDFName.of('Contents'), ref);
  cleanup();
}

/**
 * Replaces one line of text. `edit` may hold text, size, color, dx, dy, and family/bold/italic
 * (a family switches away from the document's own font). `embed(text, style)` returns a pdf-lib
 * font for characters the original font does not have. Returns {font: 'original' | 'substitute'}.
 */
export async function replaceLine(lib, doc, page, content, line, edit, embed) {
  const runs = line.runs.map(index => content.runs[index]);
  const first = runs[0];
  const text = edit.text ?? line.text;
  const size = edit.size || line.size;
  const moved = Boolean(edit.dx || edit.dy);
  const edits = runs.slice(1).map(run => {
    const {lead, move} = gap(run);
    return {start: run.start, end: run.end, text: '\n' + lead + move + '\n'};
  });
  const {lead, move} = gap(first);
  let used = 'none';
  let body = '';
  if (text.trim()) {
    const ratio = size / line.size;
    const tfs = first.tfs * ratio;
    let codes = edit.family ? null : encodeWith(first.font, text);
    let show, setup = '', restore = '', width;
    if (codes) {
      used = 'original';
      show = codesToHex(codes, first.font.bytes) + ' Tj';
      width = codes.reduce((sum, code) => sum + (codeWidth(first.font, code) / 1000 * tfs + first.charSpace +
        (first.font.bytes === 1 && code === 32 ? first.wordSpace : 0)) * first.scale, 0);
      if (ratio !== 1) {
        setup += '/' + nameToken(first.fontName) + ' ' + num(tfs) + ' Tf\n';
        restore += '/' + nameToken(first.fontName) + ' ' + num(first.tfs) + ' Tf\n';
      }
    } else {
      used = 'substitute';
      const style = {...first.font.style, ...(edit.family ? {family: edit.family, bold: Boolean(edit.bold), italic: Boolean(edit.italic)} : {})};
      const font = await embed(text, style);
      const name = page.node.newFontDictionary(font.name, font.ref).asString();
      show = font.encodeText(text).toString() + ' Tj';
      width = font.widthOfTextAtSize(text, Math.abs(tfs)) * Math.sign(tfs || 1) * first.scale;
      setup += name + ' ' + num(tfs) + ' Tf\n0 Tc 0 Tw\n';
      restore += '/' + nameToken(first.fontName) + ' ' + num(first.tfs) + ' Tf\n' + num(first.charSpace) + ' Tc ' + num(first.wordSpace) + ' Tw\n';
    }
    if (edit.color && edit.color !== line.color) {
      setup += edit.color.slice(1).match(/../g).map(part => num(parseInt(part, 16) / 255)).join(' ') + ' rg\n';
      restore += first.colorOps + '\n';
    }
    if (moved) {
      // Shift the text matrix, draw, then put both matrices back where the next operator expects them.
      const inverse = invert(first.ctm);
      if (!inverse) throw Error('This text cannot be moved.');
      const dx = edit.dx * inverse[0] + edit.dy * inverse[2], dy = edit.dx * inverse[1] + edit.dy * inverse[3];
      const matrix = m => m.map(num).join(' ') + ' Tm\n';
      const offsetInverse = invert(first.tlm);
      const offset = multiply(first.tm, offsetInverse || IDENTITY)[4];
      body = setup + matrix([first.tm[0], first.tm[1], first.tm[2], first.tm[3], first.tm[4] + dx, first.tm[5] + dy]) + show + '\n' + restore +
        matrix(first.tlm) + gap(first, offset + first.advance).move;
    } else {
      const rest = gap(first, first.advance - width).move;
      body = setup + show + '\n' + restore + rest;
    }
  } else body = move;
  edits.push({start: first.start, end: first.end, text: '\n' + lead + body + '\n'});
  writeSource(lib, doc, page, content.source, edits);
  return {font: used};
}
const nameToken = name => name.replace(/[^!-~]|[#()<>[\]{}/%]/g, char => '#' + char.charCodeAt(0).toString(16).padStart(2, '0'));

/** Moves or resizes an image to `box` ([left, bottom, right, top] in page units), or removes it when box is null. */
export function replaceImage(lib, doc, page, content, image, box) {
  let text = '';
  if (box) {
    const [l, b, r, t] = image.box;
    const sx = (box[2] - box[0]) / (r - l || 1), sy = (box[3] - box[1]) / (t - b || 1);
    const move = [sx, 0, 0, sy, box[0] - l * sx, box[1] - b * sy];
    const inverse = invert(image.ctm);
    if (!inverse) throw Error('This image cannot be moved.');
    const matrix = multiply(multiply(image.ctm, move), inverse);
    text = 'q ' + matrix.map(num).join(' ') + ' cm /' + nameToken(image.name) + ' Do Q';
  }
  writeSource(lib, doc, page, content.source, [{start: image.start, end: image.end, text: '\n' + text + '\n'}]);
}
