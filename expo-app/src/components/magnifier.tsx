import {View} from 'react-native';

import type {Point} from '@/engine/types';
import {useTheme} from '@/lib/theme';

/** `at` is the point to show. `screen` is how far down the screen the finger is. */
export type Lens = {at: Point; screen: number};
const SIZE = 128, TWICE = 2, AWAY = 40;

/** A round, larger view of the spot under the finger, held where the finger does not cover it. */
export function Magnifier({at: [x, y], screen, width, height, children}: Lens & {width: number; height: number; children: React.ReactNode}) {
  const theme = useTheme();
  // Near the top of the screen there is no room above the finger, so it goes beside it.
  const above = screen > SIZE + AWAY + 96;
  const left = above ? Math.max(-8, Math.min(width - SIZE + 8, x - SIZE / 2)) : x > width / 2 ? x - AWAY - SIZE : x + AWAY;
  const top = above ? y - AWAY - SIZE : y - SIZE / 2;
  const line = theme.contrast ? '#000000' : '#fdfdff';
  return (
    <View testID="magnifier" pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden
      style={{position: 'absolute', left, top, width: SIZE, height: SIZE, borderRadius: SIZE / 2, boxShadow: '0 8px 24px #10183a4d', backgroundColor: line, padding: 4}}>
      <View style={{flex: 1, borderRadius: SIZE / 2, overflow: 'hidden', backgroundColor: '#e6e9f2'}}>
        <View style={{position: 'absolute', width, height, left: SIZE / 2 - 4 - x * TWICE, top: SIZE / 2 - 4 - y * TWICE, transform: [{scale: TWICE}], transformOrigin: 'top left'}}>{children}</View>
        <View style={{position: 'absolute', left: SIZE / 2 - 8, top: SIZE / 2 - 8, width: 8, height: 8, borderRadius: 4, borderWidth: 2, borderColor: '#22347f'}} />
      </View>
    </View>
  );
}
