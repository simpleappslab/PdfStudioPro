import {router, useLocalSearchParams} from 'expo-router';
import {useEffect, useState} from 'react';
import {ScrollView, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';

import {Icon} from '@/components/icon';
import {openSheet, sayError, working} from '@/components/overlay';
import {Backdrop, Header} from '@/components/page';
import {PageStack} from '@/components/page-stack';
import {PEN, SignaturePicture, SignatureSheet} from '@/components/signature';
import {saveDoc} from '@/components/sheets';
import {Tap} from '@/components/tap';
import {Txt} from '@/components/text';
import {Button, Glass, IconButton} from '@/components/ui';
import {pdf} from '@/engine';
import type {PageObject, Point, Quad} from '@/engine/types';
import {objectAt, shownBox, shownSize, upright} from '@/lib/geometry';
import {create, fileId, newId, useDoc} from '@/lib/library';
import {usePages} from '@/lib/markup';
import {useSettings, type Signature} from '@/lib/settings';
import {useTheme} from '@/lib/theme';

import {PagesLoading, PagesProblem} from './reader';

type Place = {page: number; quad: Quad};
type Placed = {page: number; object: PageObject; place?: Place};

/** Fits a signature on the page, upright, inside a box or around a tap. */
function fit(signature: Signature, width: number, height: number) {
  const scale = Math.min(width / signature.w, height / signature.h);
  return {w: signature.w * scale, h: signature.h * scale, ink: {kind: 'ink' as const, color: PEN, width: Math.max(1.2, 3 * scale), paths: signature.strokes, vw: signature.w, vh: signature.h}};
}

export function Sign() {
  const {id} = useLocalSearchParams<{id: string}>();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const doc = useDoc(id);
  const {pages, error} = usePages(doc);
  const {signatures} = useSettings();
  const [chosen, setChosen] = useState(signatures[0]?.id);
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [placed, setPlaced] = useState<Placed[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const rev = doc?.rev;
  useEffect(() => { pdf.run('signPlaces', {id: fileId(id)}).then(setPlaces, () => setPlaces([])); }, [id, rev]);

  if (!doc) return <Backdrop><Header title="Not found" /><PagesProblem error="It may have been deleted." /></Backdrop>;
  const signature = signatures.find(item => item.id === chosen) ?? signatures[0];
  const open = (places ?? []).filter(place => !placed.some(item => item.place === place));

  const put = (item: Signature, page: number, centre: Point, box: [number, number], place?: Place) => {
    const {w, h, ink} = fit(item, ...box);
    const size = shownSize(pages![page]);
    const at: Point = [Math.max(w / 2, Math.min(size.width - w / 2, centre[0])), Math.max(h / 2, Math.min(size.height - h / 2, centre[1]))];
    const object: PageObject = {id: newId(), ...ink, ...upright(pages![page], at, w, h)};
    setPlaced(now => [...now, {page, object, place}]);
    setSelected(place ? null : object.id);
  };
  const putAt = (item: Signature, place: Place) => {
    const [x, y, w, h] = shownBox(pages![place.page], place.quad);
    put(item, place.page, [x + w / 2, y + h / 2], [w, h], place);
  };
  const tap = (page: number, point: Point) => {
    const hit = objectAt(pages![page], placed.filter(item => item.page === page).map(item => item.object), point);
    if (hit) return setSelected(hit.id);
    if (selected) return setSelected(null);
    const place = open.find(item => {
      const [x, y, w, h] = shownBox(pages![item.page], item.quad);
      return item.page === page && point[0] > x - 8 && point[0] < x + w + 8 && point[1] > y - 8 && point[1] < y + h + 8;
    });
    const go = (item: Signature) => place ? putAt(item, place) : put(item, page, point, [160, 56]);
    if (signature) go(signature); else add(go);
  };
  const add = (then?: (item: Signature) => void) => openSheet(<SignatureSheet onDone={item => { setChosen(item.id); then?.(item); }} />);
  const save = async () => {
    const copy = await working('Saving the signed copy', () => create(`${doc.name}, signed`, out => pdf.run('sign', {id: fileId(doc.id), objects: placed.map(({page, object}) => ({page, object})), out})));
    if (!copy) return;
    router.replace(`/doc/${copy.id}`);
    saveDoc(copy);
  };
  const remove = () => { setPlaced(now => selected ? now.filter(item => item.object.id !== selected) : now.slice(0, -1)); setSelected(null); };

  const hint = places === null ? 'Looking for places to sign' : open.length ? `${open.length} ${open.length === 1 ? 'place' : 'places'} to sign` : placed.length ? 'Signed' : 'Tap the page, or hold to zoom';
  const main = !signature ? <Button onPress={() => add(item => { if (open[0]) putAt(item, open[0]); })}>Draw your signature</Button>
    : open.length ? <Button disabled={!pages} onPress={() => putAt(signature, open[0])}>Place on the line</Button>
      : <Button disabled={!placed.length} onPress={save}>Save signed copy</Button>;
  return (
    <Backdrop>
      <Header title={doc.name} meta={hint}>
        <IconButton icon={selected ? 'trash' : 'undo'} label={selected ? 'Delete this signature' : 'Undo'} disabled={!placed.length} color={selected ? theme.danger : undefined} onPress={remove} />
      </Header>
      {error ? <PagesProblem error={error} /> : !pages || !places ? <PagesLoading /> : (
        <PageStack key={places.length ? 'found' : 'none'} flat doc={doc} pages={pages} objects={pages.map((_, page) => placed.filter(item => item.page === page).map(item => item.object))} places={open} start={places[0]?.page ?? doc.page} bottom={280}
          mode="look" ink={{color: PEN, width: 2}} selected={selected} onTap={tap} onLine={() => {}} onBox={() => {}} onObject={(page, object) => setPlaced(now => now.map(item => item.object.id === object.id ? {...item, page, object} : item))} />
      )}
      <Glass style={{position: 'absolute', left: 0, right: 0, bottom: 0, borderTopLeftRadius: 32, borderTopRightRadius: 32, borderBottomWidth: 0, padding: 16, paddingBottom: insets.bottom + 16, gap: 16}}>
        {signatures.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{marginHorizontal: -16}} contentContainerStyle={{gap: 8, paddingHorizontal: 16, paddingTop: 4, flexGrow: 1, justifyContent: 'center'}}>
            {signatures.map((item, i) => {
              const on = item === signature;
              return (
                <Tap key={item.id} label={`Signature ${i + 1}`} accessibilityRole="radio" accessibilityState={{checked: on}} aria-checked={on} feel onPress={() => setChosen(item.id)}
                  style={{width: 144, height: 72, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fdfdff', borderWidth: 3, borderColor: on ? theme.accent : 'transparent'}}>
                  <SignaturePicture signature={item} width={112} height={48} />
                </Tap>
              );
            })}
            <Tap label="New signature" onPress={() => add()} style={{width: 72, height: 72, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.tint, borderWidth: theme.line, borderColor: theme.hair}}><Icon name="plus" color={theme.action} /></Tap>
          </ScrollView>
        )}
        <View style={{width: '100%', maxWidth: 560, alignSelf: 'center', gap: 16}}>
          {main}
          {signature && open.length > 0 && placed.length > 0 && <Button kind="quiet" onPress={save}>Save without the rest</Button>}
        </View>
        {!signature && <Txt kind="meta" style={{textAlign: 'center'}}>It is kept on this phone only.</Txt>}
      </Glass>
    </Backdrop>
  );
}
