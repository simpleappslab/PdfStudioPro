import {Image} from 'expo-image';
import {router} from 'expo-router';
import {useRef, useState} from 'react';
import {ScrollView, View} from 'react-native';
import {Path, Svg} from 'react-native-svg';
import {useSafeAreaInsets} from 'react-native-safe-area-context';

import {scanName} from '@core/scan-core.mjs';

import {Icon} from '@/components/icon';
import {openSheet, say, working} from '@/components/overlay';
import {Backdrop, Header, leave} from '@/components/page';
import {ScanPicture, usePhoto} from '@/components/scan-picture';
import {ConfirmSheet} from '@/components/sheets';
import {Surface} from '@/components/surface';
import {Tap} from '@/components/tap';
import {Txt} from '@/components/text';
import {Button, IconButton, Notice, Segments, Tile} from '@/components/ui';
import type {Corner} from '@/engine/types';
import * as disk from '@/lib/disk';
import {makeScan, type Shot} from '@/lib/library';
import {pickPhotos, shots} from '@/lib/pick';
import {readPages} from '@/lib/reading';
import {getSettings} from '@/lib/settings';
import {useTheme} from '@/lib/theme';

const names = ['top left', 'top right', 'bottom right', 'bottom left'];

/** The whole photo with its four corners, each of which can be dragged. */
function Corners({shot, width, height, onChange}: {shot: Shot; width: number; height: number; onChange: (corners: Corner[]) => void}) {
  const uri = usePhoto(shot.photo);
  const scale = Math.min(width / shot.width, height / shot.height);
  const w = shot.width * scale, h = shot.height * scale;
  const [corners, setCorners] = useState(shot.corners);
  const from = useRef<Corner>({x: 0, y: 0});
  const move = (i: number, dx: number, dy: number) => setCorners(now => now.map((corner, k) => k === i ? {
    x: Math.max(0, Math.min(shot.width, from.current.x + dx / scale)), y: Math.max(0, Math.min(shot.height, from.current.y + dy / scale)),
  } : corner));
  return (
    <View style={{width: w, height: h}}>
      {uri && <Image source={{uri}} style={{width: w, height: h, borderRadius: 8}} />}
      <Svg pointerEvents="none" width={w} height={h} style={{position: 'absolute'}}><Path d={corners.map((corner, i) => `${i ? 'L' : 'M'}${corner.x * scale} ${corner.y * scale}`).join('') + 'z'} fill="#35c9f514" stroke="#35c9f5" strokeWidth={3} /></Svg>
      {corners.map((corner, i) => (
        <View key={i} style={{position: 'absolute', left: corner.x * scale - 24, top: corner.y * scale - 24, width: 48, height: 48, alignItems: 'center', justifyContent: 'center'}}>
          <View style={{width: 24, height: 24, borderRadius: 12, backgroundColor: '#f5f7ff', borderWidth: 4, borderColor: '#35c9f5'}} />
          <Surface accessibilityLabel={`Move the ${names[i]} corner`} onStart={() => { from.current = corners[i]; }} onMove={(_at, [dx, dy]) => move(i, dx, dy)} onEnd={() => onChange(corners)} />
        </View>
      ))}
    </View>
  );
}

export function Review() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const pages = shots.useValue();
  const [at, setAt] = useState(pages.length - 1);
  const [edges, setEdges] = useState(false);
  const [room, setRoom] = useState({width: 0, height: 0});
  const index = Math.min(Math.max(at, 0), pages.length - 1);
  const shot = pages[index];
  if (!shot) return (
    <Backdrop><Header title="Scanned pages" /><View style={{flex: 1, justifyContent: 'center'}}>
      <Notice art={<Tile icon="scan" />} title="No pages yet" actions={<><Button onPress={() => router.replace('/scan')}>Scan a page</Button><Button kind="quiet" onPress={() => { pickPhotos(true); }}>Use a photo</Button></>}>Scan a page or pick a photo to start a PDF.</Notice>
    </View></Backdrop>
  );
  const change = (values: Partial<Shot>) => shots.set(now => now.map((other, i) => i === index ? {...other, ...values} : other));
  const remove = () => { shots.set(now => now.filter((_, i) => i !== index)); setEdges(false); };
  const clear = () => { shots.set([]); disk.removeFolder('cache/photos'); };
  const finish = async () => {
    const doc = await working(pages.length > 1 ? `Making a PDF of ${pages.length} pages` : 'Making the PDF', () => makeScan(pages, scanName(new Date())));
    if (!doc) return;
    clear();
    router.dismissAll();
    router.push(`/doc/${doc.id}`);
    if (getSettings().readScans) readPages(doc.id).then(text => { if (text.pages.some(Boolean)) say('Scan is searchable now'); }, () => say('The words in this scan could not be read. Try Read text later.'));
  };
  const back = () => openSheet(<ConfirmSheet title="Throw these pages away?" text={`${pages.length === 1 ? 'The page has' : `The ${pages.length} pages have`} not been made into a PDF yet.`} action="Throw away" run={() => { clear(); leave(); }} />);
  return (
    <Backdrop>
      <Header title={edges ? 'Drag the corners' : `Page ${index + 1} of ${pages.length}`} meta={edges ? 'Put them on the edges of the page' : 'Not saved yet'} onBack={edges ? () => setEdges(false) : back}>
        {edges ? <IconButton icon="check" label="Use these corners" filled onPress={() => setEdges(false)} /> : <>
          <IconButton icon="crop" label="Adjust the edges" onPress={() => setEdges(true)} />
          <IconButton icon="trash" label="Delete this page" color={theme.danger} onPress={remove} />
        </>}
      </Header>
      <View style={{flex: 1, marginHorizontal: edges ? 24 : 16, marginVertical: 16, alignItems: 'center', justifyContent: 'center'}} onLayout={({nativeEvent: {layout}}) => setRoom(layout)}>
        {room.width > 0 && (edges ? <Corners key={shot.photo} shot={shot} {...room} onChange={corners => change({corners})} /> : <ScanPicture shot={shot} {...room} />)}
      </View>
      {!edges && (
        <View style={{paddingHorizontal: 16, paddingBottom: insets.bottom + 16, gap: 16, width: '100%', maxWidth: 560, alignSelf: 'center'}}>
          <Segments label="Look" options={[{id: 'auto', name: 'Auto'}, {id: 'bw', name: 'Black and white'}, {id: 'original', name: 'Photo'}]} value={shot.filter} onChange={filter => change({filter})} />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap: 8}}>
            {pages.map((page, i) => (
              <Tap key={page.photo} label={`Page ${i + 1}`} accessibilityState={{selected: i === index}} aria-pressed={i === index} onPress={() => setAt(i)} style={{padding: 4, borderRadius: 12, borderWidth: 3, borderColor: i === index ? theme.accent : 'transparent', alignItems: 'center'}}>
                <ScanPicture shot={page} width={48} height={64} side={300} />
              </Tap>
            ))}
            <Tap label="Scan another page" onPress={() => router.dismissTo('/scan')} style={{width: 72, minHeight: 78, borderRadius: 16, alignItems: 'center', justifyContent: 'center', gap: 4, backgroundColor: theme.tint, borderWidth: theme.line, borderColor: theme.hair}}><Icon name="plus" color={theme.action} /><Txt kind="tab">Add</Txt></Tap>
          </ScrollView>
          <Button onPress={finish}>{pages.length > 1 ? `Make a PDF of ${pages.length} pages` : 'Make the PDF'}</Button>
        </View>
      )}
    </Backdrop>
  );
}
