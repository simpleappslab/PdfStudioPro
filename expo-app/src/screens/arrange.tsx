import {router, useLocalSearchParams} from 'expo-router';
import {useMemo, useState} from 'react';
import {FlatList, useWindowDimensions, View} from 'react-native';

import {moveItems} from '@core/organizer-core.mjs';

import {closeSheet, openSheet, say, sayError, working} from '@/components/overlay';
import {Backdrop, Header, leave} from '@/components/page';
import {PagePicture} from '@/components/page-picture';
import {ConfirmSheet} from '@/components/sheets';
import {Tap} from '@/components/tap';
import {Txt} from '@/components/text';
import {IconButton} from '@/components/ui';
import {pdf} from '@/engine';
import {shownSize} from '@/lib/geometry';
import {create, edit, fileId, getDoc, useDoc, type Doc} from '@/lib/library';
import {usePages} from '@/lib/markup';
import {pickPdfs} from '@/lib/pick';
import {useTheme} from '@/lib/theme';

import {Dock, DockItem, PagesLoading, PagesProblem} from './reader';

type Cell = {key: string; source: number; page: number; turn: number; wide: number};
const GAP = 8;

export function Arrange() {
  const {id, split} = useLocalSearchParams<{id: string; split?: string}>();
  const theme = useTheme();
  const {width} = useWindowDimensions();
  const doc = useDoc(id);
  const {pages, error} = usePages(doc);
  const first = useMemo<Cell[]>(() => (pages ?? []).map((page, i) => ({key: `0-${i}`, source: 0, page: i, turn: 0, wide: shownSize(page).width / shownSize(page).height})), [pages]);
  const [changed, setChanged] = useState<Cell[] | null>(null);
  const [past, setPast] = useState<(Cell[] | null)[]>([]);
  const [sources, setSources] = useState<string[]>([id]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [moving, setMoving] = useState(false);
  if (!doc) return <Backdrop><Header title="Not found" /><PagesProblem error="It may have been deleted." /></Backdrop>;

  const cells = changed ?? first;
  const update = (next: Cell[]) => { setPast(now => [...now, changed]); setChanged(next); };
  const undo = () => { setChanged(past.at(-1)!); setPast(now => now.slice(0, -1)); setPicked(new Set()); setMoving(false); };
  const wide = Math.min(width, 720), columns = wide > 560 ? 5 : 3;
  const column = (wide - 32 - GAP * (columns - 1)) / columns;

  const press = (cell: Cell) => {
    if (moving) {
      setMoving(false);
      if (!picked.has(cell.key)) update(moveItems(cells, (item: Cell) => picked.has(item.key), cells.indexOf(cell)));
      return;
    }
    setPicked(now => { const next = new Set(now); if (!next.delete(cell.key)) next.add(cell.key); return next; });
  };
  const remove = () => {
    if (picked.size === cells.length) return say('A PDF needs at least one page.');
    update(cells.filter(cell => !picked.has(cell.key)));
    setPicked(new Set());
  };
  const extract = async () => {
    const chosen = cells.filter(cell => picked.has(cell.key));
    const made = await working('Making a new PDF', () => create(`${doc.name}, ${chosen.length} ${chosen.length === 1 ? 'page' : 'pages'}`, out => pdf.run('plan', {sources: sources.map(fileId), plan: chosen, out, copy: true})));
    if (made) { say(`Saved as ${made.name}`); if (split) router.replace(`/doc/${made.id}`); else setPicked(new Set()); }
  };
  const add = async () => {
    try {
      const [more] = await pickPdfs();
      if (!more) return;
      if (more.locked) return say('That PDF is protected, so its pages cannot be used.');
      const info = await pdf.run('info', {id: fileId(more.id)});
      const source = sources.length;
      setSources(now => [...now, more.id]);
      update([...cells, ...info.pages.map((page, i) => ({key: `${source}-${i}`, source, page: i, turn: 0, wide: shownSize(page).width / shownSize(page).height}))]);
    } catch (problem) { sayError(problem); }
  };
  const save = async () => {
    if (!changed) return leave();
    const done = await working('Saving the pages', async () => {
      await edit(doc, 'Pages arranged', out => pdf.run('plan', {sources: sources.map(fileId), plan: cells, out}));
      return true;
    });
    if (done) leave();
  };
  const back = () => changed ? openSheet(<ConfirmSheet title="Leave without saving?" text="The new page order is not saved yet." action="Leave" run={leave} />) : (closeSheet(), leave());
  const none = !picked.size;
  return (
    <Backdrop>
      <Header title={split ? 'Split a PDF' : 'Arrange pages'} meta={moving ? 'Tap where they should go' : picked.size ? `${picked.size} selected` : split ? 'Tap the pages to pull out' : `${cells.length || doc.pages} pages, tap to select`} onBack={back}>
        <IconButton icon="undo" label="Undo" disabled={!past.length} onPress={undo} />
        {!split && <IconButton icon="check" label="Save and close" filled onPress={save} />}
      </Header>
      {error ? <PagesProblem error={error} /> : !pages ? <PagesLoading /> : (
        <FlatList data={cells} key={columns} numColumns={columns} keyExtractor={cell => cell.key} extraData={[picked, moving]} showsVerticalScrollIndicator={false}
          columnWrapperStyle={{gap: GAP}} contentContainerStyle={{padding: 16, paddingTop: 8, paddingBottom: 136, gap: GAP, width: wide, alignSelf: 'center'}}
          renderItem={({item, index}) => {
            const on = picked.has(item.key);
            const room = column - 16, tall = room * 4 / 3;
            const w = Math.min(room, tall * item.wide), h = w / item.wide;
            const fit = item.turn % 180 ? Math.min(room / h, tall / w, 1) : 1;
            const file = item.source ? getDoc(sources[item.source]) as Doc : doc;
            return (
              <Tap label={`Page ${index + 1}`} accessibilityState={{selected: on}} aria-pressed={on} feel onPress={() => press(item)}
                style={{width: column, padding: 8, gap: 8, borderRadius: 16, alignItems: 'center', backgroundColor: on ? theme.accent : undefined}}>
                <View style={{height: tall, justifyContent: 'center'}}>
                  <View style={{transform: [{scale: fit}]}}><PagePicture doc={file} page={item.page} width={w} height={h} turn={item.turn} /></View>
                </View>
                <Txt kind="label" color={on ? theme.onAccent : theme.ink}>{`Page ${index + 1}`}</Txt>
              </Tap>
            );
          }} />
      )}
      {pages && <Dock>
        <View style={{flexDirection: 'row'}}>
          {split ? <DockItem icon="split" name={none ? 'Pick pages first' : `Make a PDF from ${picked.size}`} on={!none} disabled={none} onPress={extract} /> : <>
            <DockItem icon="rotate" name="Rotate" disabled={none} onPress={() => update(cells.map(cell => picked.has(cell.key) ? {...cell, turn: (cell.turn + 90) % 360} : cell))} />
            <DockItem icon="move" name="Move" on={moving} disabled={none || picked.size === cells.length} onPress={() => setMoving(now => !now)} />
            <DockItem icon="split" name="Extract" disabled={none} onPress={extract} />
            <DockItem icon="trash" name="Delete" disabled={none} onPress={remove} />
            <DockItem icon="plus" name="Add" onPress={add} />
          </>}
        </View>
      </Dock>}
    </Backdrop>
  );
}
