import {useState} from 'react';
import {View} from 'react-native';
import {Path, Svg} from 'react-native-svg';

import {inkFrom, smooth} from '@core/annot-core.mjs';

import type {Point} from '@/engine/types';
import {newId} from '@/lib/library';
import {changeSettings, getSettings, type Signature} from '@/lib/settings';
import {useTheme} from '@/lib/theme';

import {closeSheet} from './overlay';
import {Surface} from './surface';
import {Txt} from './text';
import {Button, Link} from './ui';

/** An SVG path through a freehand line. */
export const pathOf = (points: Point[]) => smooth(points).map((part: number[], i: number) => (i ? 'C' : 'M') + part.map(n => n.toFixed(1)).join(' ')).join('');
export const PEN = '#1d3fbf';

export function SignaturePicture({signature, width, height, color = PEN}: {signature: Signature; width: number; height: number; color?: string}) {
  return (
    <Svg width={width} height={height} viewBox={`0 0 ${signature.w} ${signature.h}`} fill="none">
      {signature.strokes.map((stroke, i) => <Path key={i} d={pathOf(stroke)} stroke={color} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />)}
    </Svg>
  );
}

/** A place to sign with a finger. The signature stays on this phone. */
export function SignatureSheet({onDone}: {onDone?: (signature: Signature) => void}) {
  const theme = useTheme();
  const [strokes, setStrokes] = useState<Point[][]>([]);
  const save = () => {
    const ink = inkFrom(strokes, {width: 3, color: PEN});
    const signature = {id: newId(), strokes: ink.paths as Point[][], w: ink.w, h: ink.h};
    changeSettings({signatures: [...getSettings().signatures, signature]});
    closeSheet();
    onDone?.(signature);
  };
  return (
    <View style={{gap: 16}}>
      <View style={{flexDirection: 'row', alignItems: 'center', paddingLeft: 8, minHeight: 48}}>
        <Txt kind="heading" style={{flex: 1}}>Sign with your finger</Txt>
        {strokes.length > 0 && <Link onPress={() => setStrokes([])}>Clear</Link>}
      </View>
      <View
        style={{height: 200, borderRadius: 24, backgroundColor: '#fdfdff', overflow: 'hidden', borderWidth: 1, borderColor: theme.contrast ? theme.hair : theme.segment}}>
        <View pointerEvents="none" style={{position: 'absolute', left: 24, right: 24, bottom: 48, height: 1, backgroundColor: '#8b96b8'}} />
        <Svg pointerEvents="none" style={{position: 'absolute', inset: 0}} fill="none">
          {strokes.map((stroke, i) => <Path key={i} d={pathOf(stroke)} stroke={PEN} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />)}
        </Svg>
        <Surface testID="signature-pad" accessibilityLabel="Signature area" onStart={point => setStrokes(now => [...now, [point]])} onMove={point => setStrokes(now => [...now.slice(0, -1), [...now.at(-1)!, point]])} onEnd={() => {}} />
      </View>
      <Button disabled={!strokes.length} onPress={save}>Use this signature</Button>
    </View>
  );
}
