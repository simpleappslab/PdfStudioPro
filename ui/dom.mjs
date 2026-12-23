// PDF Studio Pro: small DOM helpers shared by the page view, the editor and the organizer.
export function el(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (name === 'text') node.textContent = value;
    else if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else if (value === true) node.setAttribute(name, '');
    else if (value !== false && value != null) node.setAttribute(name, value);
  }
  node.append(...children.flat().filter(child => child != null && child !== false));
  return node;
}

const SVG = 'http://www.w3.org/2000/svg';
export function svg(tag, attributes = {}, ...children) {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) if (value != null) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

const GLYPHS = {
  select: 'm5 3 13 8-5.6 1.4L9 18 5 3Z',
  textedit: 'M4 7V4h11v3M9.5 4v13M7 17h4M20 9v12M18 9h4M18 21h4',
  text: 'M5 7V4h14v3M12 4v16M9 20h6',
  highlight: 'm9 13 7-9 4 3-7 9-4-3Zm0 0-3 4 1 3 5-4M4 21h6',
  pen: 'M4 20c5-1 2-9 6-11s3 7 7 5 1-7 3-9',
  shapes: 'M4 4h10v10H4ZM15 10a5.5 5.5 0 1 1-5 6',
  rect: 'M4 6h16v12H4Z',
  ellipse: 'M12 6c5 0 8 2.700 8 6s-3 6-8 6-8-2.700-8-6 3-6 8-6Z',
  line: 'M5 19 19 5',
  arrow: 'M5 19 19 5M10 5h9v9',
  sign: 'M3 17c3-6 5 2 8-3s4 4 7 0M3 21h18M14 7l4-4 3 3-4 4-4 1Z',
  image: 'M4 5h16v14H4ZM4 16l5-5 4 4 3-3 4 4M15 9h.01',
  note: 'M4 4h16v12H11l-5 4v-4H4ZM8 8h8M8 12h5',
  check: 'm5 12 5 5 9-10',
  cross: 'M6 6l12 12M18 6 6 18',
  dot: 'M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6Z',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6',
  copy: 'M9 9h11v11H9ZM5 15H4V4h11v1',
  underline: 'M7 4v7a5 5 0 0 0 10 0V4M5 21h14',
  strike: 'M4 12h16M16 7c-1-2-7-3-8 0-.6 2 1 3 4 4M8 17c1 2.600 8 3 8-1',
  bold: 'M7 4h6a4 4 0 0 1 0 8H7ZM7 12h7a4 4 0 0 1 0 8H7Z',
  italic: 'M10 4h8M6 20h8M14 4l-4 16',
  left: 'M4 6h16M4 12h10M4 18h13',
  center: 'M4 6h16M7 12h10M5 18h14',
  right: 'M4 6h16M10 12h10M7 18h13',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  print: 'M7 8V3h10v5M7 17H4V8h16v9h-3M7 14h10v7H7Z',
  grid: 'M4 4h6v6H4ZM14 4h6v6h-6ZM4 14h6v6H4ZM14 14h6v6h-6Z',
  rotate: 'M20 11a8 8 0 1 0-2 6M20 4v7h-7',
  move: 'M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3',
  extract: 'M6 3h8l4 4v6M14 3v4h4M6 3v18h6M15 18h7m-3-3 3 3-3 3',
  redact: 'M4 5h16M4 19h16M4 9h16v6H4Z',
  fill: 'm5 11 7-7 7 7-7 7ZM4 21h16M12 4 9 1',
  form: 'M4 5h16v6H4ZM4 15h4v4H4ZM11 17h9',
  keyboard: 'M3 6h18v12H3ZM7 10h.01M11 10h.01M15 10h.01M8 14h8',
  close: 'M6 6l12 12M18 6 6 18',
  install: 'M12 3v11m-4-4 4 4 4-4M4 17v4h16v-4',
  restore: 'M4 12a8 8 0 1 0 3-6M4 4v5h5M12 8v5l3 2',
  file: 'M6 3h8l4 4v14H6ZM14 3v4h4',
  crop: 'M7 3v14h14M3 7h14v14',
};
export function icon(name, size = 19) {
  const node = svg('svg', {viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8,
    'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: 'workspace-icon'}, svg('path', {d: GLYPHS[name]}));
  return node;
}
export const bridge = () => globalThis.PDFStudioBridge;
export const readStore = key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
export const writeStore = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } };
export const isTyping = target => target instanceof HTMLElement && (target.isContentEditable || /^(?:INPUT|TEXTAREA|SELECT)$/.test(target.tagName) && !['checkbox', 'radio', 'button', 'range', 'color'].includes(target.type));
