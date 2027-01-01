import {router, useLocalSearchParams} from 'expo-router';
import {useCallback, useEffect, useRef, useState} from 'react';
import {View} from 'react-native';

import {closeSheet, openSheet, sayError, working} from '@/components/overlay';
import {Backdrop, Header, leave} from '@/components/page';
import {PageStack} from '@/components/page-stack';
import {ConfirmSheet, saveDoc, SheetTitle} from '@/components/sheets';
import {Txt} from '@/components/text';
import {Button, IconButton, Segments} from '@/components/ui';
import {pdf} from '@/engine';
import type {PageObject, Point, Quad, TextLine} from '@/engine/types';
import {boundsOf, objectAt, shownBox, toPage} from '@/lib/geometry';
import {create, fileId, newId, useDoc} from '@/lib/library';
import {usePages} from '@/lib/markup';
import {useTheme} from '@/lib/theme';

import {Dock, PagesLoading, PagesProblem} from './reader';

type Cover = {page: number; object: PageObject};
const cover = (page: number, [x, y, w, h]: Quad): Cover => ({page, object: {id: newId(), kind: 'rect', color: '#000000', fill: '#000000', width: 0, x, y, w, h, r: 0}});

/** Covers private words, then makes a copy that no longer holds them. */
export function Redact() {
  const {id} = useLocalSearchParams<{id: string}>();
  const theme = useTheme();
  const doc = useDoc(id);
  const {pages, error} = usePages(doc);
  const [way, setWay] = useState<'line' | 'box'>('line');
  const [covers, setCovers] = useState<Cover[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [page, setPage] = useState(doc?.page ?? 0);
  const lines = useRef(new Map<number, Promise<TextLine[]>>());
  const [bare, setBare] = useState<Record<number, boolean>>({});

  const linesOf = useCallback((at: number) => {
    if (!lines.current.has(at)) lines.current.set(at, pdf.run('lines', {id: fileId(id), page: at}).then(found => { setBare(now => ({...now, [at]: !found.length})); return found; }));
    return lines.current.get(at)!;
  }, [id]);
  useEffect(() => { linesOf(page).catch(() => {}); }, [linesOf, page]);

  if (!doc) return <Backdrop><Header title="Not found" /><PagesProblem error="It may have been deleted." /></Backdrop>;
  const add = (next: Cover) => setCovers(now => [...now, next]);
  const tap = async (at: number, point: Point) => {
    const info = pages![at];
    const hit = objectAt(info, covers.filter(item => item.page === at).map(item => item.object), point, 4);
    if (hit) return setSelected(hit.id === selected ? null : hit.id);
    if (selected) return setSelected(null);
    try {
      const [x, y] = toPage(info, ...point);
      const line = (await linesOf(at)).find(({quad: [lx, ly, lw, lh]}) => x > lx - 6 && x < lx + lw + 6 && y > ly - 3 && y < ly + lh + 3);
      // A little taller than the line, for letters with marks above and below.
      if (line) add(cover(at, [line.quad[0] - 2, line.quad[1] - line.quad[3] * 0.08, line.quad[2] + 4, line.quad[3] * 1.16]));
    } catch (problem) { sayError(problem); }
  };
  const box = (at: number, [x, y, w, h]: Quad) => {
    const [x1, y1] = toPage(pages![at], x, y), [x2, y2] = toPage(pages![at], x + w, y + h);
    const next = cover(at, [Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1)]);
    add(next);
    setSelected(next.object.id);
  };
  const remove = () => { setCovers(now => selected ? now.filter(item => item.object.id !== selected) : now.slice(0, -1)); setSelected(null); };
  const make = async () => {
    closeSheet();
    const boxes = covers.map(({page: at, object}) => ({page: at, box: shownBox(pages![at], boundsOf(object))}));
    const copy = await working('Blacking out the text', () => create(`${doc.name}, blacked out`, out => pdf.run('redact', {id: fileId(id), boxes, out})));
    if (!copy) return;
    router.replace(`/doc/${copy.id}`);
    saveDoc(copy);
  };
  const confirm = () => openSheet(
    <View style={{gap: 16}}>
      <SheetTitle>Make a blacked out copy?</SheetTitle>
      <Txt color={theme.muted} style={{paddingHorizontal: 8}}>What is under the black boxes is removed from the copy, and nobody can bring it back. Your own PDF is not changed.</Txt>
      <Txt color={theme.muted} style={{paddingHorizontal: 8}}>To be sure nothing stays hidden, every page of the copy becomes a picture. Use Read text on it to search its words again.</Txt>
      <Button onPress={make}>Make the copy</Button>
      <Button kind="quiet" onPress={closeSheet}>Keep checking</Button>
    </View>,
  );
  const back = () => covers.length ? openSheet(<ConfirmSheet title="Leave without a copy?" text="The black boxes are not saved." action="Leave" run={leave} />) : leave();
  const hint = way === 'box' ? 'Drag over what to hide' : bare[page] ? 'No text to tap here, drag a box' : 'Tap a line, or hold to zoom';
  return (
    <Backdrop>
      <Header title="Black out text" meta={selected ? 'Drag to move, or delete it' : hint} onBack={back}>
        <IconButton icon={selected ? 'trash' : 'undo'} label={selected ? 'Delete this box' : 'Undo'} disabled={!covers.length} color={selected ? theme.danger : undefined} onPress={remove} />
      </Header>
      {error ? <PagesProblem error={error} /> : !pages ? <PagesLoading /> : (
        <PageStack flat doc={doc} pages={pages} objects={pages.map((_, at) => covers.filter(item => item.page === at).map(item => item.object))} start={doc.page} bottom={176}
          mode={way === 'box' ? 'box' : 'tap'} ink={{color: '#000000', width: 1}} selected={selected} onPage={setPage} onTap={tap} onLine={() => {}} onBox={box}
          onObject={(at, object) => setCovers(now => now.map(item => item.object.id === object.id ? {page: at, object} : item))} />
      )}
      {!error && <Dock>
        <View style={{gap: 8}}>
          <Segments label="How to choose" options={[{id: 'line', name: 'Tap lines'}, {id: 'box', name: 'Drag a box'}]} value={way} onChange={next => { setWay(next); setSelected(null); }} />
          <Button disabled={!covers.length || !pages} onPress={confirm}>{covers.length ? `Black out ${covers.length} ${covers.length === 1 ? 'place' : 'places'}` : 'Choose what to hide'}</Button>
        </View>
      </Dock>}
    </Backdrop>
  );
}
