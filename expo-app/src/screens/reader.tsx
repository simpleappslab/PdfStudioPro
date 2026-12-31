import {router, useLocalSearchParams} from 'expo-router';
import {useCallback, useEffect, useRef, useState} from 'react';
import {View, useWindowDimensions} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';

import {inkFrom} from '@core/annot-core.mjs';

import type {IconName} from '@/components/icon';
import {Icon} from '@/components/icon';
import {closeSheet, openSheet, say, sayError} from '@/components/overlay';
import {Backdrop, Header, leave} from '@/components/page';
import {PageStack, type Mode} from '@/components/page-stack';
import {FileSheet, openPdf, saveDoc, SheetTitle, Swatches} from '@/components/sheets';
import {Tap} from '@/components/tap';
import {Txt} from '@/components/text';
import {Bone, Button, Field, Glass, IconButton, Link, Notice, Segments} from '@/components/ui';
import {pdf} from '@/engine';
import type {PageObject, Point, Quad, TextLine} from '@/engine/types';
import {objectAt, shownSize, toPage, upright} from '@/lib/geometry';
import {fileId, getDoc, newId, updateDoc, useDoc} from '@/lib/library';
import {useMarkup, usePages} from '@/lib/markup';
import {useReading} from '@/lib/reading';
import {useTheme} from '@/lib/theme';

type Tool = 'highlight' | 'pen' | 'text';
const markers = [['Blue', '#8fe3fb'], ['Amber', '#ffd98f'], ['Pink', '#ffb8cd'], ['Green', '#b5ebbf']];
const pens = [['Blue', '#1d45d8'], ['Black', '#161a2c'], ['Red', '#c02649'], ['Green', '#1c7a4b']];

function TextSheet({start, onDone}: {start?: PageObject; onDone: (text: string, size: number, color: string) => void}) {
  const [text, setText] = useState(start?.text ?? '');
  const [size, setSize] = useState(String(start?.size ?? 14));
  const [color, setColor] = useState(start?.color ?? pens[1][1]);
  const sizes = [{id: '10', name: 'Small'}, {id: '14', name: 'Medium'}, {id: '20', name: 'Large'}];
  return (
    <View style={{gap: 16}}>
      <SheetTitle>{start ? 'Change text' : 'Add text'}</SheetTitle>
      <Field label="Text" placeholder="Type here" value={text} onChangeText={setText} tall autoFocus />
      <Segments label="Text size" options={sizes.some(option => option.id === size) ? sizes : [...sizes, {id: size, name: size}]} value={size} onChange={setSize} />
      <Swatches colors={pens} value={color} onChange={setColor} />
      <Button disabled={!text.trim()} onPress={() => { closeSheet(); onDone(text.replace(/\s+$/, ''), Number(size), color); }}>{start ? 'Save text' : 'Put on the page'}</Button>
    </View>
  );
}

export function DockItem({icon, name, on, ...props}: {icon: IconName; name: string; on?: boolean; onPress: () => void; disabled?: boolean}) {
  const theme = useTheme();
  return (
    <Tap label={name} accessibilityState={{selected: on}} aria-pressed={on} feel {...props} style={{flex: 1, minHeight: 56, borderRadius: 24, alignItems: 'center', justifyContent: 'center', gap: 4, backgroundColor: on ? theme.accent : undefined}}>
      <Icon name={icon} color={on ? theme.onAccent : theme.ink} />
      <Txt kind="tab" color={on ? theme.onAccent : theme.ink} numberOfLines={1}>{name}</Txt>
    </Tap>
  );
}
export function Dock({children}: {children: React.ReactNode}) {
  const insets = useSafeAreaInsets();
  return <Glass style={{position: 'absolute', left: 16, right: 16, bottom: Math.max(insets.bottom, 16), borderRadius: 32, padding: 8, maxWidth: 560, marginHorizontal: 'auto'}}>{children}</Glass>;
}

export function PagesLoading() {
  const {width} = useWindowDimensions();
  const wide = Math.min(width - 32, 720);
  return <View style={{alignItems: 'center', gap: 16, paddingTop: 8}} accessibilityLabel="Opening the PDF"><Bone width={wide} height={wide * 1.41} /><Bone width={wide} height={wide * 1.41} /></View>;
}

export function PagesProblem({error}: {error: string}) {
  return <Notice title="This PDF could not be opened" actions={<><Button onPress={openPdf}>Choose another PDF</Button><Button kind="quiet" onPress={leave}>Back to files</Button></>}>{error}</Notice>;
}

export function Reader() {
  const params = useLocalSearchParams<{id: string; tool?: Tool}>();
  const theme = useTheme();
  const doc = useDoc(params.id);
  const {pages, error} = usePages(doc);
  const markup = useMarkup(doc, sayError);
  const reading = useReading(params.id);
  const [tool, setTool] = useState<Tool | null>(params.tool ?? null);
  const [marker, setMarker] = useState(markers[0][1]);
  const [pen, setPen] = useState(pens[0][1]);
  const [selected, setSelected] = useState<{page: number; id: string} | null>(null);
  const [page, setPage] = useState(doc?.page ?? 0);
  const start = useRef(page).current;
  const lines = useRef(new Map<string, Promise<TextLine[]>>());
  const [bare, setBare] = useState<Record<string, boolean>>({});

  const id = doc?.id, rev = doc?.rev;
  // Opening a file moves it to the top of the list, and it reopens on the page they left.
  useEffect(() => { if (id) updateDoc(id, {at: Date.now()}); }, [id]);
  useEffect(() => { if (id && getDoc(id)?.page !== page) updateDoc(id, {page}); }, [id, page]);

  const linesOf = useCallback((at: number) => {
    const key = `${id}-${rev}-${at}`;
    if (!lines.current.has(key)) lines.current.set(key, pdf.run('lines', {id: fileId(id!), page: at}).then(found => { setBare(now => ({...now, [key]: !found.length})); return found; }));
    return lines.current.get(key)!;
  }, [id, rev]);
  useEffect(() => { if (id && tool === 'highlight') linesOf(page).catch(() => {}); }, [id, tool, page, linesOf]);
  const freehand = tool === 'highlight' && bare[`${id}-${rev}-${page}`];
  const mode: Mode = tool === 'pen' ? 'draw' : freehand ? 'box' : tool ? 'tap' : 'look';

  if (!doc) return <Backdrop><Header title="Not found" /><PagesProblem error="It may have been deleted." /></Backdrop>;
  const {objects, change} = markup;
  const picked = selected && objects[selected.page]?.find(object => object.id === selected.id);
  const swap = (at: number, next: PageObject) => change(at, objects[at].map(object => object.id === next.id ? next : object));
  const estimate = (text: string, size: number) => {
    const rows = text.split('\n');
    return [Math.max(...rows.map(row => row.length)) * size * 0.52 + 6, rows.length * size * 1.25 + 4];
  };

  const tap = async (at: number, point: Point) => {
    const info = pages![at];
    if (tool === 'highlight') {
      const [x, y] = toPage(info, ...point);
      const line = (await linesOf(at)).find(({quad: [lx, ly, lw, lh]}) => x > lx - 6 && x < lx + lw + 6 && y > ly - 3 && y < ly + lh + 3);
      if (!line) return;
      const quad = line.quad.map(n => Math.round(n * 100) / 100) as Quad;
      const same = objects[at].find(object => object.kind === 'highlight' && object.quads!.some(other => Math.abs(other[0] - quad[0]) < 1 && Math.abs(other[1] - quad[1]) < 1));
      if (same?.color === marker) change(at, objects[at].filter(object => object !== same));
      else change(at, [...objects[at].filter(object => object !== same), {id: newId(), kind: 'highlight', color: marker, quads: [quad]}]);
    } else if (tool === 'text') {
      openSheet(<TextSheet onDone={(text, size, color) => {
        const [w, h] = estimate(text, size);
        const shown = shownSize(info);
        // Keep the text on the page even when the tap was near its edge.
        const left = Math.max(2, Math.min(point[0], shown.width - w - 2)), top = Math.max(2, Math.min(point[1] - size * 0.6, shown.height - h - 2));
        const next: PageObject = {id: newId(), kind: 'text', text, size, color, font: 'Helvetica', ...upright(info, [left + w / 2, top + h / 2], w, h)};
        change(at, [...objects[at], next]);
        setTool(null);
        setSelected({page: at, id: next.id});
      }} />);
    } else {
      const hit = objectAt(info, objects[at] ?? [], point);
      setSelected(hit ? {page: at, id: hit.id} : null);
    }
  };
  const draw = (at: number, line: Point[]) => {
    const info = pages![at];
    change(at, [...objects[at], {id: newId(), ...inkFrom([line.map(([x, y]) => toPage(info, x, y))], {width: 2.4, color: pen}) as Omit<PageObject, 'id'>}]);
  };
  const box = (at: number, [x, y, w, h]: Quad) => {
    const info = pages![at];
    const [x1, y1] = toPage(info, x, y), [x2, y2] = toPage(info, x + w, y + h);
    change(at, [...objects[at], {id: newId(), kind: 'highlight', color: marker, quads: [[Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1)]]}]);
  };
  const choose = (next: Tool) => {
    if (doc.locked) return say('This PDF is protected, so it can be read here but not changed.');
    setSelected(null);
    setTool(now => now === next ? null : next);
  };
  const editText = () => openSheet(<TextSheet start={picked!} onDone={(text, size, color) => { const [w, h] = estimate(text, size); swap(selected!.page, {...picked!, text, size, color, w, h}); }} />);
  const go = async (path: string) => { await markup.flush(); router.push(path as never); };

  const state = reading ? `reading page ${Math.min(reading.done + 1, reading.total)}` : doc.locked ? 'protected' : markup.saved ? 'saved' : 'saving';
  return (
    <Backdrop>
      <Header title={doc.name} meta={`Page ${page + 1} of ${doc.pages}, ${state}`}>
        <IconButton icon="undo" label="Undo" disabled={!markup.canUndo} onPress={() => { setSelected(null); markup.undo(); }} />
        <IconButton icon="share" label="Save or share" onPress={async () => { await markup.flush(); saveDoc(getDoc(doc.id)!); }} />
        <IconButton icon="more" label="More for this file" onPress={async () => { await markup.flush(); openSheet(<FileSheet id={doc.id} />); }} style={{marginRight: -8}} />
      </Header>
      {error ? <PagesProblem error={error} /> : !pages ? <PagesLoading /> : (
        <PageStack doc={doc} pages={pages} objects={objects} start={start} bottom={176} mode={mode} ink={tool === 'pen' ? {color: pen, width: 2.4} : {color: marker, width: 1}} selected={selected?.id ?? null}
          onPage={setPage} onTap={tap} onLine={draw} onBox={box} onObject={swap} />
      )}
      {!error && <Dock>
        {(tool || picked) && (
          <View style={{flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingHorizontal: 8, paddingBottom: 8}}>
            {picked ? (
              <>
                {picked.kind === 'text' ? <Link onPress={editText}>Change text</Link> : <Swatches colors={picked.kind === 'highlight' ? markers : pens} value={picked.color} onChange={color => swap(selected!.page, {...picked, color})} />}
                <View style={{flex: 1}} />
                <IconButton icon="trash" label="Delete this mark" color={theme.danger} onPress={() => { change(selected!.page, objects[selected!.page].filter(object => object.id !== picked.id)); setSelected(null); }} />
              </>
            ) : (
              <>
                {tool !== 'text' && <Swatches colors={tool === 'pen' ? pens : markers} value={tool === 'pen' ? pen : marker} onChange={tool === 'pen' ? setPen : setMarker} />}
                <Txt kind="meta" style={{flex: 1, textAlign: tool === 'text' ? 'left' : 'right'}}>{tool === 'text' ? 'Tap where you want to type' : tool === 'pen' ? 'Draw on the page' : freehand ? 'Drag over a part' : 'Tap a line'}</Txt>
              </>
            )}
          </View>
        )}
        <View style={{flexDirection: 'row'}}>
          <DockItem icon="highlight" name="Highlight" on={tool === 'highlight'} onPress={() => choose('highlight')} />
          <DockItem icon="pen" name="Draw" on={tool === 'pen'} onPress={() => choose('pen')} />
          <DockItem icon="text" name="Text" on={tool === 'text'} onPress={() => choose('text')} />
          <DockItem icon="sign" name="Sign" onPress={() => doc.locked ? choose('text') : go(`/doc/${doc.id}/sign`)} />
          <DockItem icon="pages" name="Pages" onPress={() => doc.locked ? choose('text') : go(`/doc/${doc.id}/arrange`)} />
        </View>
      </Dock>}
    </Backdrop>
  );
}
