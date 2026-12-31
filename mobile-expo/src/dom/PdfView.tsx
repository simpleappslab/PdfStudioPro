'use dom';

import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import * as pdfWorker from 'pdfjs-dist/legacy/build/pdf.worker.mjs';
import { PointerEvent, TouchEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { HIGHLIGHT, INK, INK_WIDTH, Mark, Point, SIGN_WIDTH, SignMark, TextMark, Tool, newId } from '../lib/marks';

// Runs the PDF reader in this page, with no network request for a worker file.
(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = pdfWorker;

type Props = {
  data: string;
  marks: Mark[];
  tool: Tool | null;
  selected: string | null;
  top: number;
  bottom: number;
  goTo: { page: number; key: number };
  onReady: (pages: number) => Promise<void>;
  onFail: (reason: 'password' | 'damaged') => Promise<void>;
  onTap: () => Promise<void>;
  onScroll: () => Promise<void>;
  onPlace: (page: number, middle: number) => Promise<void>;
  onThumb: (page: number, image: string, ratio: number) => Promise<void>;
  onStroke: (active: boolean) => Promise<void>;
  onAdd: (mark: Mark) => Promise<void>;
  onMove: (id: string, x: number, y: number) => Promise<void>;
  onSelect: (id: string | null) => Promise<void>;
  dom?: import('expo/dom').DOMProps;
};

const TOP_BAR = 72;
const DOCK = 144;
type Size = { ratio: number };
const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));
const path = (points: Point[], w: number, h: number) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${(x * w).toFixed(1)} ${(y * h).toFixed(1)}`).join('') + (points.length === 1 ? 'l0 .1' : '');

export default function PdfView(props: Props) {
  const { data, tool, top, bottom, goTo } = props;
  const latest = useRef(props);
  latest.current = props;
  const scroller = useRef<HTMLDivElement>(null);
  const last = useRef({ y: 0 });
  const [doc, setDoc] = useState<pdfjs.PDFDocumentProxy | null>(null);
  const [sizes, setSizes] = useState<Size[]>([]);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    let live = true;
    const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
    const task = pdfjs.getDocument({ data: bytes });
    (async () => {
      const file = await task.promise;
      const list: Size[] = [];
      for (let n = 1; n <= file.numPages; n += 1) {
        const view = (await file.getPage(n)).getViewport({ scale: 1 });
        list.push({ ratio: view.height / view.width });
      }
      if (!live) return;
      setSizes(list);
      setDoc(file);
      void latest.current.onReady(file.numPages);
      for (let n = 1; live && n <= Math.min(file.numPages, 60); n += 1) {
        const page = await file.getPage(n);
        const canvas = document.createElement('canvas');
        const view = page.getViewport({ scale: (n === 1 ? 720 : 240) / page.getViewport({ scale: 1 }).width });
        canvas.width = view.width;
        canvas.height = view.height;
        await page.render({ canvas, viewport: view }).promise;
        if (live) void latest.current.onThumb(n, canvas.toDataURL('image/jpeg', 0.8), view.width / view.height);
      }
    })().catch(error => {
      if (live) void latest.current.onFail(error?.name === 'PasswordException' ? 'password' : 'damaged');
    });
    return () => { live = false; void task.destroy(); };
  }, [data]);

  useEffect(() => {
    const node = scroller.current;
    if (!node) return;
    const measure = () => setWidth(Math.min(node.clientWidth - 16, 820));
    const watcher = new ResizeObserver(measure);
    watcher.observe(node);
    measure();
    return () => watcher.disconnect();
  }, []);

  const report = useCallback(() => {
    const node = scroller.current;
    if (!node) return;
    const middle = node.getBoundingClientRect().top + node.clientHeight / 2;
    for (const page of node.querySelectorAll<HTMLElement>('[data-page]')) {
      const box = page.getBoundingClientRect();
      if (box.bottom >= middle || !page.nextElementSibling) {
        void latest.current.onPlace(Number(page.dataset.page), clamp((middle - box.top) / box.height, 0.05, 0.9));
        return;
      }
    }
  }, []);

  useEffect(() => {
    if (!doc || !width) return;
    if (goTo.key || goTo.page > 1) scroller.current?.querySelector(`[data-page="${goTo.page}"]`)?.scrollIntoView();
    // Our own jump is not the reader scrolling, so it must not hide the controls.
    last.current.y = scroller.current?.scrollTop ?? 0;
    report();
  }, [doc, width > 0, goTo.key]);

  // While a tool keeps the bars on screen, leave room to scroll the page clear of them.
  const pinned = !!tool || !!props.selected;
  const wasPinned = useRef(false);
  useLayoutEffect(() => {
    const node = scroller.current;
    if (!node || pinned === wasPinned.current) return;
    wasPinned.current = pinned;
    node.scrollTop += pinned ? TOP_BAR : -TOP_BAR;
    last.current.y = node.scrollTop;
  }, [pinned]);

  // One finger draws, two fingers scroll.
  const two = useRef<number | null>(null);
  const middleOf = (event: TouchEvent) => (event.touches[0].clientY + event.touches[1].clientY) / 2;
  const touchStart = (event: TouchEvent) => { if (event.touches.length === 2) { two.current = middleOf(event); panning.current = true; } };
  const touchMove = (event: TouchEvent) => {
    if (two.current === null || event.touches.length !== 2 || !scroller.current) return;
    const y = middleOf(event);
    scroller.current.scrollTop += two.current - y;
    two.current = y;
  };
  const touchEnd = (event: TouchEvent) => { if (event.touches.length < 2) two.current = null; if (!event.touches.length) panning.current = false; };
  const panning = useRef(false);

  const scrolled = () => {
    const y = scroller.current?.scrollTop ?? 0;
    if (y - last.current.y > 8) void latest.current.onScroll();
    if (Math.abs(y - last.current.y) > 8) { last.current.y = y; report(); }
  };

  return (
    <div ref={scroller} onScroll={scrolled} data-scroller onTouchStart={touchStart} onTouchMove={touchMove} onTouchEnd={touchEnd} onTouchCancel={touchEnd}
      onClick={() => { if (latest.current.selected) void latest.current.onSelect(null); else if (!latest.current.tool) void latest.current.onTap(); }}
      style={{ position: 'absolute', inset: 0, overflowY: 'auto', overflowX: 'hidden', WebkitOverflowScrolling: 'touch', paddingTop: top + (pinned ? TOP_BAR : 0), paddingBottom: bottom + (pinned ? DOCK : 0), boxSizing: 'border-box', touchAction: 'pan-y', userSelect: 'none', WebkitUserSelect: 'none', WebkitTapHighlightColor: 'transparent' }}>
      {doc && width ? sizes.map((size, i) => (
        <Page key={i} doc={doc} number={i + 1} width={width} height={width * size.ratio} view={latest} panning={panning} marks={props.marks} tool={tool} selected={props.selected} />
      )) : null}
    </div>
  );
}

type PageProps = { doc: pdfjs.PDFDocumentProxy; number: number; width: number; height: number; view: { current: Props }; panning: { current: boolean }; marks: Mark[]; tool: Tool | null; selected: string | null };

function Page({ doc, number, width, height, view, panning, marks, tool, selected }: PageProps) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(false);
  const [stroke, setStroke] = useState<Point[] | null>(null);
  const line = useRef<Point[]>([]);
  const mine = useMemo(() => marks.filter(mark => mark.page === number), [marks, number]);

  useEffect(() => {
    const watcher = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { rootMargin: '1200px 0px' });
    if (box.current) watcher.observe(box.current);
    return () => watcher.disconnect();
  }, []);

  useEffect(() => {
    if (!near) return;
    let task: pdfjs.RenderTask | undefined;
    let live = true;
    void doc.getPage(number).then(page => {
      const node = canvas.current;
      if (!live || !node) return;
      const scale = (width / page.getViewport({ scale: 1 }).width) * Math.min(window.devicePixelRatio || 1, 2.5);
      const viewport = page.getViewport({ scale });
      node.width = viewport.width;
      node.height = viewport.height;
      task = page.render({ canvas: node, viewport });
      task.promise.catch(() => undefined);
    });
    return () => { live = false; task?.cancel(); };
  }, [near, doc, number, width]);

  const at = (event: PointerEvent): Point => {
    const area = box.current!.getBoundingClientRect();
    return [clamp((event.clientX - area.left) / area.width), clamp((event.clientY - area.top) / area.height)];
  };
  const drawing = tool === 'draw' || tool === 'highlight';
  const start = (event: PointerEvent<HTMLDivElement>) => {
    if (!drawing || !event.isPrimary) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    line.current = [at(event)];
    setStroke(line.current);
    void view.current.onStroke(true);
  };
  const move = (event: PointerEvent) => {
    if (!line.current.length) return;
    if (panning.current) { line.current = []; setStroke(null); void view.current.onStroke(false); return; }
    line.current = [...line.current, at(event)];
    setStroke(line.current);
  };
  const finish = () => {
    const points = line.current;
    if (!points.length) return;
    line.current = [];
    setStroke(null);
    void view.current.onStroke(false);
    if (tool === 'draw') void view.current.onAdd({ id: newId(), type: 'ink', page: number, points });
    else {
      const area = highlightBox(points, width, height);
      if (area.w * width > 8) void view.current.onAdd({ id: newId(), type: 'highlight', page: number, ...area });
    }
  };
  const click = (event: React.MouseEvent) => {
    if (tool !== 'text' || view.current.selected) return;
    event.stopPropagation();
    const area = box.current!.getBoundingClientRect();
    const size = 16 / 374;
    void view.current.onAdd({
      id: newId(), type: 'text', page: number, text: '', size, bold: false,
      x: clamp((event.clientX - area.left) / area.width, 0, 0.8), y: clamp((event.clientY - area.top) / area.height - (size * width * 0.6) / height, 0, 0.96),
    });
  };

  const live = stroke && tool === 'highlight' ? highlightBox(stroke, width, height) : null;
  return (
    <div ref={box} data-page={number} onPointerDown={start} onPointerMove={move} onPointerUp={finish} onPointerCancel={finish} onClick={click}
      style={{ position: 'relative', width, height, margin: '0 auto 16px', background: '#fff', borderRadius: 8, overflow: 'hidden', boxShadow: '0 16px 48px rgba(11,8,48,.45)', touchAction: drawing ? 'none' : 'pan-y', scrollMarginTop: 0 }}>
      {near ? <canvas ref={canvas} aria-label={`Page ${number}`} role="img" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} /> : null}
      <svg width={width} height={height} style={{ position: 'absolute', inset: 0, pointerEvents: 'none', mixBlendMode: 'multiply' }}>
        {[...mine, ...(live ? [{ id: 'live', type: 'highlight' as const, ...live }] : [])].map(mark => mark.type === 'highlight'
          ? <rect key={mark.id} x={mark.x * width} y={mark.y * height} width={mark.w * width} height={mark.h * height} fill={HIGHLIGHT} /> : null)}
        {mine.map(mark => mark.type === 'ink' ? <path key={mark.id} d={path(mark.points, width, height)} fill="none" stroke={INK} strokeWidth={INK_WIDTH * width} strokeLinecap="round" strokeLinejoin="round" /> : null)}
        {stroke && tool === 'draw' ? <path d={path(stroke, width, height)} fill="none" stroke={INK} strokeWidth={INK_WIDTH * width} strokeLinecap="round" strokeLinejoin="round" /> : null}
      </svg>
      {mine.map(mark => mark.type === 'text' || mark.type === 'sign'
        ? <Movable key={mark.id} mark={mark} width={width} height={height} view={view} active={selected === mark.id} locked={drawing} /> : null)}
    </div>
  );
}

function highlightBox(points: Point[], width: number, height: number) {
  const [first] = points;
  const end = points[points.length - 1];
  // A mostly level drag marks one line of text, so give it the height of a line.
  const level = Math.abs(end[1] - first[1]) * height < 18;
  const line = (width * 0.054) / height;
  const y = level ? first[1] - line / 2 : Math.min(first[1], end[1]);
  return { x: Math.min(first[0], end[0]), y: clamp(y), w: Math.abs(end[0] - first[0]), h: level ? line : Math.abs(end[1] - first[1]) };
}

function Movable({ mark, width, height, view, active, locked }: { mark: TextMark | SignMark; width: number; height: number; view: { current: Props }; active: boolean; locked: boolean }) {
  const from = useRef<{ x: number; y: number } | null>(null);
  const [shift, setShift] = useState({ x: 0, y: 0 });
  useEffect(() => setShift({ x: 0, y: 0 }), [mark.x, mark.y]);
  const down = (event: PointerEvent<HTMLDivElement>) => {
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    from.current = { x: event.clientX, y: event.clientY };
  };
  const move = (event: PointerEvent) => { if (from.current) setShift({ x: event.clientX - from.current.x, y: event.clientY - from.current.y }); };
  const up = (event: PointerEvent) => {
    if (!from.current) return;
    const dx = event.clientX - from.current.x;
    const dy = event.clientY - from.current.y;
    from.current = null;
    if (Math.hypot(dx, dy) > 4) void view.current.onMove(mark.id, clamp(mark.x + dx / width, 0, 0.96), clamp(mark.y + dy / height, 0, 0.97));
    void view.current.onSelect(mark.id);
  };
  const w = mark.type === 'sign' ? mark.w * width : 0;
  const dot = (side: object) => <span style={{ position: 'absolute', width: 12, height: 12, borderRadius: 8, background: '#4338ca', border: '2px solid #fff', ...side }} />;
  return (
    <div onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { from.current = null; setShift({ x: 0, y: 0 }); }} onClick={event => event.stopPropagation()} data-mark={mark.type}
      style={{ position: 'absolute', left: mark.x * width, top: mark.y * height, transform: `translate(${shift.x}px,${shift.y}px)`, touchAction: 'none', cursor: 'move', pointerEvents: locked ? 'none' : 'auto', outline: active ? '2px solid #4338ca' : 'none', outlineOffset: 4 }}>
      {mark.type === 'text'
        ? <span style={{ display: 'block', whiteSpace: 'pre', fontFamily: '"Times New Roman", Tinos, Times, serif', fontWeight: mark.bold ? 700 : 400, fontSize: mark.size * width, lineHeight: 1.2, color: mark.text ? '#14161f' : '#565b6b' }}>{mark.text || 'Your text'}</span>
        : <svg width={w} height={w * mark.ratio} style={{ display: 'block', overflow: 'visible' }}>
            {mark.strokes.map((points, i) => <path key={i} d={path(points, w, w * mark.ratio)} fill="none" stroke={mark.color} strokeWidth={SIGN_WIDTH * w} strokeLinecap="round" strokeLinejoin="round" />)}
          </svg>}
      {active ? <>{dot({ left: -11, top: -11 })}{dot({ right: -11, bottom: -11 })}</> : null}
    </div>
  );
}
