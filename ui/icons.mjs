// Pagebrisk PDF: shared line icons and a small element builder.
export function el(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (name === 'text') node.textContent = value;
    else if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else if (value === true) node.setAttribute(name, '');
    else if (value !== false && value != null) node.setAttribute(name, value);
  }
  node.append(...children.filter(child => child != null && child !== false));
  return node;
}

const SVG = 'http://www.w3.org/2000/svg';
const GLYPHS = {
  home: 'M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1Z',
  edit: 'M4 20h4L19 9l-4-4L4 16Z',
  sign: 'M3 17c3-6 5 2 8-3s4 4 7 0M3 21h18',
  merge: 'M7 4v6a4 4 0 0 0 4 4h6M17 20v-6M14 11l3 3 3-3',
  scan: 'M4 8V4h4m8 0h4v4m0 8v4h-4M8 20H4v-4M4 12h16',
  convert: 'M7 7h11l-3-3M17 17H6l3 3',
  compress: 'M8 3v6H2m14 12v-6h6M2 9l7-7m13 13-7 7',
  compare: 'M9 4v16M15 4v16M4 8h5M15 16h5',
  batch: 'M4 6h12M4 12h16M4 18h9',
  sample: 'M6 3h8l4 4v14H6ZM9 13h6M9 17h4',
  search: 'M10.5 5a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11Zm4.5 10 4.5 4.5',
  upload: 'M12 16V4M6 10l6-6 6 6M4 20h16',
  close: 'M6 6l12 12M18 6 6 18',
  share: 'M12 15V3M8 7l4-4 4 4M7 11H5v10h14V11h-2',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14',
  check: 'm5 12 5 5 9-10',
  certify: 'M7 10V7a5 5 0 0 1 10 0v3M5 10h14v11H5ZM12 14v3',
  send: 'M21 3 10 14M21 3l-7 18-4-7-7-4 18-7Z',
  office: 'M14 3H6v18h12V7ZM14 3v4h4M9 12l1.5 5L12 13l1.5 4L15 12',
  palette: 'M12 3a9 9 0 1 0 0 18c1 0 1.5-.8 1.2-1.7-.4-1.1.4-2.3 1.6-2.3H17a4 4 0 0 0 4-4c0-5-4-10-9-10ZM7.5 11h.01M10 7h.01M15 7h.01',
  back: 'm15 5-7 7 7 7',
  next: 'm9 5 7 7-7 7',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  tools: 'M4 5h6v6H4ZM14 5h6v6h-6ZM4 15h6v5H4ZM14 15h6v5h-6Z',
  highlight: 'M4 20h16M8 16l-2-2 8-9 4 4-8 7ZM8 16H5l1-2',
  text: 'M5 6V4h14v2M12 4v16M9 20h6',
  number: 'M6 3h12v18H6ZM10 17h4',
  stamp: 'M9 14c0-3-2-4-2-6a5 5 0 0 1 10 0c0 2-2 3-2 6M5 14h14v4H5ZM5 21h14',
  form: 'M4 5h16v5H4ZM4 14h16v5H4ZM7 7.5h4',
  pages: 'M8 4h12v13H8ZM4 8v12h12',
  crop: 'M7 3v14h14M3 7h14v14',
  bookmark: 'M7 4h10v16l-5-4-5 4Z',
  image: 'M3 5h18v14H3ZM3 16l5-5 4 4 3-3 6 6',
  lock: 'M7 10V7a5 5 0 0 1 10 0v3M5 10h14v11H5Z',
  redact: 'M4 5h16M4 19h16M4 10h16v4H4Z',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 11v5M12 8h.01',
  save: 'M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4',
  open: 'M3 18V6a2 2 0 0 1 2-2h4l2 3h8a2 2 0 0 1 2 2v2M3 18l3-7h15l-3 7Z',
  print: 'M7 8V3h10v5M7 17H4V8h16v9h-3M7 14h10v7H7Z',
  keyboard: 'M3 6h18v12H3ZM7 10h.01M11 10h.01M15 10h.01M8 14h8',
  file: 'M6 3h8l4 4v14H6ZM14 3v4h4',
  plus: 'M12 5v14M5 12h14',
  person: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21c0-4 3.5-6 8-6s8 2 8 6',
};
export function icon(name, size = 20) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('workspace-icon');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', GLYPHS[name]);
  svg.append(path);
  return svg;
}
