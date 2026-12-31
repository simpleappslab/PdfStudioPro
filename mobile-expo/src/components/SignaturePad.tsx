import { useMemo, useRef } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import type { Point } from '../lib/marks';
import type { Signature } from '../lib/store';
import { colors, radius } from '../theme/tokens';

export type Drawing = Point[][];
const d = (points: Point[]) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('') + (points.length === 1 ? 'l0 .1' : '');

type Props = { lines: Drawing; color: string; onChange: (lines: Drawing) => void };

export function SignaturePad({ lines, color, onChange }: Props) {
  const now = useRef({ lines, onChange });
  now.current = { lines, onChange };
  const base = useRef<Point>([0, 0]);
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: event => {
      base.current = [event.nativeEvent.locationX, event.nativeEvent.locationY];
      now.current.onChange([...now.current.lines, [base.current]]);
    },
    onPanResponderMove: (_, { dx, dy }) => {
      const all = now.current.lines;
      now.current.onChange([...all.slice(0, -1), [...(all[all.length - 1] ?? []), [base.current[0] + dx, base.current[1] + dy]]]);
    },
  }), []);
  return (
    <View style={styles.pad} aria-label="Draw your signature here" {...pan.panHandlers}>
      <View style={styles.line} />
      <Svg width="100%" height="100%" style={{ pointerEvents: 'none' }}>
        {lines.map((points, i) => <Path key={i} d={d(points)} fill="none" stroke={color} strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round" />)}
      </Svg>
    </View>
  );
}

// Trims the empty space around the drawing and stores it as fractions of its own box.
export function toSignature(lines: Drawing, color: string): Signature | null {
  const all = lines.flat();
  if (all.length < 4) return null;
  const xs = all.map(p => p[0]);
  const ys = all.map(p => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  const w = Math.max(...xs) - x;
  const h = Math.max(Math.max(...ys) - y, 1);
  if (w < 16) return null;
  return { color, ratio: h / w, strokes: lines.map(line => line.map(([a, b]) => [(a - x) / w, (b - y) / h] as Point)) };
}

const styles = StyleSheet.create({
  pad: { height: 176, borderRadius: radius.control, backgroundColor: colors.white, overflow: 'hidden', cursor: 'auto' },
  line: { position: 'absolute', left: 24, right: 24, bottom: 32, height: 1, backgroundColor: colors.line, pointerEvents: 'none' },
});
