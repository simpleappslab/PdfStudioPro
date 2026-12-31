import {memo, useEffect, useRef, useState} from 'react';
import {FlatList, Pressable, useWindowDimensions, View} from 'react-native';
import {Ellipse, G, Path, Rect, Svg, Text as SvgText} from 'react-native-svg';

import {arrowHead, LINE_HEIGHT, lineEnds, resize, smooth, TEXT_PAD} from '@core/annot-core.mjs';

import type {PageInfo, PageObject, Point, Quad} from '@/engine/types';
import {boundsOf, isMark, matrixOf, shownBox, shownSize, toPage} from '@/lib/geometry';
import type {Doc} from '@/lib/library';
import {useTheme} from '@/lib/theme';

import {PagePicture} from './page-picture';
import {pathOf} from './signature';
import {Surface} from './surface';
import {Txt} from './text';

export type Mode = 'look' | 'tap' | 'draw' | 'box';
type Shared = {
  doc: Doc;
  /** What a finger does: look (tap selects), tap, draw a line, or drag a box. */
  mode: Mode;
  ink: {color: string; width: number};
  selected: string | null;
  /** Taps and lines arrive in points of the shown page. */
  onTap: (page: number, at: Point) => void;
  onLine: (page: number, line: Point[]) => void;
  onBox: (page: number, box: Quad) => void;
  onObject: (page: number, object: PageObject) => void;
};
type Place = {page: number; quad: Quad};
const FONTS: Record<string, string> = process.env.EXPO_OS === 'android' ? {Times: 'serif', Courier: 'monospace', Helvetica: 'sans-serif'} : {Times: 'Times New Roman', Courier: 'Courier', Helvetica: 'Helvetica'};
const BASE: Record<string, number> = {Times: 0.963, Courier: 0.891, Helvetica: 0.97};

const Drawn = memo(function Drawn({object}: {object: PageObject}) {
  const {kind, color, x = 0, y = 0, w = 0, h = 0, r = 0, width = 1} = object;
  if (kind === 'underline' || kind === 'strike') {
    return <>{object.quads!.map(([qx, qy, qw, qh], i) => <Path key={i} d={`M${qx} ${qy + qh * (kind === 'strike' ? 0.55 : 0.92)}h${qw}`} stroke={color} strokeWidth={Math.max(1, qh * 0.07)} />)}</>;
  }
  if (kind === 'highlight') return null;
  let shape: React.ReactNode = null;
  if (kind === 'ink') {
    const sx = w / object.vw!, sy = h / object.vh!;
    shape = object.paths!.map((path, i) => <Path key={i} d={smooth(path.map(([px, py]) => [px * sx, py * sy])).map((part: number[], k: number) => (k ? 'C' : 'M') + part.join(' ')).join('')} stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" />);
  } else if (kind === 'line' || kind === 'arrow') {
    const ends = lineEnds({...object, width}) as Point[];
    const head = kind === 'arrow' ? arrowHead(ends as [any, any], width) as Point[] : null;
    shape = <Path d={`M${ends[0].join(' ')}L${ends[1].join(' ')}${head ? `M${head[0].join(' ')}L${ends[1].join(' ')}L${head[1].join(' ')}` : ''}`} stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" />;
  } else if (kind === 'rect') shape = <Rect x={width / 2} y={width / 2} width={w - width} height={h - width} stroke={object.width ? color : undefined} strokeWidth={width} fill={object.fill || 'none'} />;
  else if (kind === 'ellipse') shape = <Ellipse cx={w / 2} cy={h / 2} rx={(w - width) / 2} ry={(h - width) / 2} stroke={object.width ? color : undefined} strokeWidth={width} fill={object.fill || 'none'} />;
  else if (kind === 'note') shape = <Path d={`M1 1h${w - 2}v${h - 6}h${-w * 0.5}l${-w * 0.2} 4v-4h${-w * 0.3 + 2}z`} fill={color} stroke="#59512f" />;
  else if (kind === 'text') {
    const size = object.size!, font = object.font || 'Helvetica';
    shape = <>
      {object.fill && <Rect width={w} height={h} fill={object.fill} />}
      {object.text!.split('\n').map((line, i) => <SvgText key={i} x={TEXT_PAD} y={TEXT_PAD + size * (LINE_HEIGHT * i + BASE[font])} fontSize={size} fontFamily={FONTS[font]} fill={color}>{line}</SvgText>)}
    </>;
  }
  return <G transform={`translate(${x} ${y}) rotate(${r} ${w / 2} ${h / 2})`}>{shape}</G>;
});

/** The box around a chosen object: drag it to move, drag its corner to size it. */
function Handles({info, object, scale, zoom, onChange, onPreview}: {info: PageInfo; object: PageObject; scale: number; zoom: React.RefObject<number>; onChange: (object: PageObject) => void; onPreview: (object: PageObject | null) => void}) {
  const theme = useTheme();
  const latest = useRef<PageObject | null>(null);
  const from = useRef(object);
  const dragging = useRef(false);
  // Each drag starts from where the object was when the finger came down.
  useEffect(() => { if (!dragging.current) from.current = object; }, [object]);
  const [x, y, w, h] = shownBox(info, boundsOf(object)).map(n => n * scale);
  const line = theme.contrast ? '#000000' : '#22347f';
  const follow = (make: (dx: number, dy: number) => PageObject) => ({
    onStart: () => { latest.current = null; dragging.current = true; },
    onMove: (_at: Point, [mx, my]: Point) => {
      const [zx, zy] = toPage(info, 0, 0), [px, py] = toPage(info, mx / scale / zoom.current!, my / scale / zoom.current!);
      latest.current = make(px - zx, py - zy);
      onPreview(latest.current);
    },
    onEnd: () => { dragging.current = false; if (latest.current) onChange(latest.current); onPreview(null); },
  });
  return (
    <>
      <View pointerEvents="none" style={{position: 'absolute', left: x - 6, top: y - 6, width: w + 12, height: h + 12, borderWidth: 2, borderColor: line, borderRadius: 8, borderStyle: 'dashed'}} />
      {!isMark(object) && <>
        <Surface accessibilityLabel="Drag to move" testID="move" style={{inset: undefined, left: x - 6, top: y - 6, width: w + 12, height: h + 12}} {...follow((dx, dy) => ({...from.current, x: from.current.x! + dx, y: from.current.y! + dy}))} />
        {object.kind !== 'text' && object.kind !== 'note' && <>
          <View pointerEvents="none" style={{position: 'absolute', left: x + w - 6, top: y + h - 6, width: 24, height: 24, borderRadius: 12, backgroundColor: '#fdfdff', borderWidth: 4, borderColor: line}} />
          <Surface accessibilityLabel="Drag to change the size" testID="size" style={{inset: undefined, left: x + w - 18, top: y + h - 18, width: 48, height: 48}} {...follow((dx, dy) => ({...from.current, ...resize(from.current, 'se', dx, dy, {keepRatio: from.current.kind === 'ink'})}))} />
        </>}
      </>}
    </>
  );
}

const PageView = memo(function PageView({index, info, objects, width, places, zoom, doc, mode, ink, selected, onTap, onLine, onBox, onObject}: Shared & {
  index: number; info: PageInfo; objects: PageObject[]; width: number; places?: Place[]; zoom: React.RefObject<number>;
}) {
  const [line, setLine] = useState<Point[]>([]);
  const points = useRef<Point[]>([]);
  const [moving, setMoving] = useState<PageObject | null>(null);
  const size = shownSize(info), scale = width / size.width, height = size.height * scale;
  const shown = moving ? objects.map(object => object.id === moving.id ? moving : object) : objects;
  const chosen = shown.find(object => object.id === selected);
  const box = line.length > 1 && mode === 'box' ? [Math.min(line[0][0], line.at(-1)![0]), Math.min(line[0][1], line.at(-1)![1]), Math.abs(line[0][0] - line.at(-1)![0]), Math.abs(line[0][1] - line.at(-1)![1])] : null;
  const end = () => {
    const done = points.current;
    points.current = [];
    setLine([]);
    if (mode === 'draw' && done.length) onLine(index, done.map(([x, y]) => [x / scale, y / scale]));
    if (mode === 'box' && box && box[2] > 8 && box[3] > 4) onBox(index, box.map(n => n / scale) as Quad);
  };
  return (
    <View style={{width, height}} testID={`page-${index + 1}`} accessibilityLabel={`Page ${index + 1}`}>
      <PagePicture doc={doc} page={index} width={width} height={height} base={!doc.locked} radius={8} />
      {shown.filter(object => object.kind === 'highlight').flatMap(object => object.quads!.map((quad, i) => {
        const [x, y, w, h] = shownBox(info, quad).map(n => n * scale);
        return <View key={object.id + i} pointerEvents="none" style={{position: 'absolute', left: x, top: y, width: w, height: h, backgroundColor: object.color, mixBlendMode: 'multiply', opacity: 0.85}} />;
      }))}
      <Svg pointerEvents="none" width={width} height={height} style={{position: 'absolute'}} fill="none">
        <G transform={`scale(${scale}) matrix(${matrixOf(info).join(' ')})`}>{shown.map(object => <Drawn key={object.id} object={object} />)}</G>
        {mode === 'draw' && line.length > 0 && <Path d={pathOf(line)} stroke={ink.color} strokeWidth={ink.width * scale} strokeLinecap="round" strokeLinejoin="round" />}
        {box && <Rect x={box[0]} y={box[1]} width={box[2]} height={box[3]} fill={ink.color} fillOpacity={0.5} />}
      </Svg>
      {places?.filter(place => place.page === index).map(({quad}, i) => {
        const [x, y, w, h] = shownBox(info, quad).map(n => n * scale);
        return <View key={i} pointerEvents="none" style={{position: 'absolute', left: x, top: y, width: w, height: h, borderRadius: 8, backgroundColor: '#fbe4ece6', borderWidth: 1.5, borderColor: '#a3184a', alignItems: 'center', justifyContent: 'center'}}><Txt kind="label" color="#a3184a" numberOfLines={1}>Sign here</Txt></View>;
      })}
      {mode === 'look' || mode === 'tap'
        ? <Pressable accessibilityLabel={`Page ${index + 1}`} style={{position: 'absolute', inset: 0}} onPress={({nativeEvent}) => {
          // Browsers name these differently.
          const {locationX, locationY, offsetX, offsetY} = nativeEvent as typeof nativeEvent & {offsetX: number; offsetY: number};
          onTap(index, [(locationX ?? offsetX) / scale, (locationY ?? offsetY) / scale]);
        }} />
        : <Surface onStart={point => { points.current = [point]; setLine([point]); }} onMove={point => { points.current = [...points.current, point]; setLine(points.current); }} onEnd={end} />}
      {chosen && <Handles info={info} object={chosen} scale={scale} zoom={zoom} onPreview={setMoving} onChange={object => onObject(index, object)} />}
    </View>
  );
});

const GAP = 16;
/** Every page, one under the other. */
export function PageStack({pages, objects, places, start = 0, bottom, onPage, ...shared}: Shared & {
  pages: PageInfo[]; objects: PageObject[][]; places?: Place[]; start?: number; bottom: number; onPage?: (page: number) => void;
}) {
  const window = useWindowDimensions();
  const width = Math.min(window.width - 32, 720);
  const zoom = useRef(1);
  const tops: number[] = [];
  let total = 8;
  for (const page of pages) {
    tops.push(total);
    const size = shownSize(page);
    total += size.height * width / size.width + GAP;
  }
  const seen = useRef(start);
  return (
    <FlatList data={pages} keyExtractor={(_, index) => String(index)} initialScrollIndex={Math.min(start, pages.length - 1)} extraData={[objects, shared.mode, shared.selected, places]}
      getItemLayout={(_, index) => ({index, offset: tops[index], length: (tops[index + 1] ?? total) - tops[index]})}
      initialNumToRender={2} windowSize={5} maxToRenderPerBatch={2} scrollEnabled={shared.mode === 'look' || shared.mode === 'tap'}
      minimumZoomScale={1} maximumZoomScale={4} bouncesZoom centerContent keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} scrollEventThrottle={64}
      onScroll={({nativeEvent}) => {
        zoom.current = nativeEvent.zoomScale || 1;
        const middle = (nativeEvent.contentOffset.y + nativeEvent.layoutMeasurement.height / 3) / zoom.current;
        const now = Math.max(0, tops.findLastIndex(top => top <= middle));
        if (now !== seen.current) { seen.current = now; onPage?.(now); }
      }}
      contentContainerStyle={{paddingTop: 8, paddingBottom: bottom, alignItems: 'center'}}
      renderItem={({item, index}) => <View style={{paddingBottom: GAP}}><PageView {...shared} index={index} info={item} objects={objects[index] ?? NONE} places={places} width={width} zoom={zoom} /></View>} />
  );
}
const NONE: PageObject[] = [];
