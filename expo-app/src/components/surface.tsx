import {useRef} from 'react';
import {View, type GestureResponderEvent, type ViewProps} from 'react-native';

import type {Point} from '@/engine/types';

type Props = ViewProps & {onStart: (at: Point, height: number) => void; onMove: (at: Point, moved: Point, height: number) => void; onEnd: () => void};

/** An empty layer that follows one finger. It has no children, so points are always its own. `height` is where the finger is on the screen. */
export function Surface({onStart, onMove, onEnd, style, ...props}: Props) {
  const from = useRef<Point>([0, 0]);
  const at = (event: GestureResponderEvent): Point => [event.nativeEvent.locationX, event.nativeEvent.locationY];
  return (
    <View {...props} style={[{position: 'absolute', inset: 0, touchAction: 'none'} as object, style]}
      onStartShouldSetResponder={event => event.nativeEvent.touches.length < 2} onResponderTerminationRequest={() => false}
      onResponderGrant={event => { from.current = [event.nativeEvent.pageX, event.nativeEvent.pageY]; onStart(at(event), event.nativeEvent.pageY); }}
      onResponderMove={event => onMove(at(event), [event.nativeEvent.pageX - from.current[0], event.nativeEvent.pageY - from.current[1]], event.nativeEvent.pageY)}
      onResponderRelease={onEnd} onResponderTerminate={onEnd} />
  );
}
