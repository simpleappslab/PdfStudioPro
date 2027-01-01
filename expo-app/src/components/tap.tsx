import * as Haptics from 'expo-haptics';
import {useState} from 'react';
import {Pressable, type PressableProps, type StyleProp, type ViewStyle} from 'react-native';
import Animated, {useReducedMotion} from 'react-native-reanimated';

import {useTheme} from '@/lib/theme';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);
export const felt = () => { if (process.env.EXPO_OS !== 'web') Haptics.selectionAsync().catch(() => {}); };

export type TapProps = Omit<PressableProps, 'style' | 'children'> & {label?: string; style?: StyleProp<ViewStyle>; feel?: boolean; children?: React.ReactNode};

/** Every control in the app: it gives a little under the finger and shows keyboard focus. */
export function Tap({label, style, feel, onPress, disabled, children, ...props}: TapProps) {
  const theme = useTheme();
  const still = useReducedMotion();
  const [down, setDown] = useState(false);
  const [focused, setFocused] = useState(false);
  return (
    <AnimatedPressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} {...props}
      accessibilityState={{disabled: !!disabled, ...props.accessibilityState}}
      onPress={event => { if (feel) felt(); onPress?.(event); }}
      onPressIn={() => setDown(true)} onPressOut={() => setDown(false)}
      onFocus={event => { if (process.env.EXPO_OS === 'web') setFocused((event.target as unknown as Element).matches(':focus-visible')); }} onBlur={() => setFocused(false)}
      style={[style, {
        transform: [{scale: down && !still ? 0.97 : 1}], opacity: disabled ? 0.45 : down ? 0.8 : 1,
        transitionProperty: ['transform', 'opacity'], transitionDuration: 150, transitionTimingFunction: 'ease-out',
      }, focused && {outlineWidth: 3, outlineStyle: 'solid', outlineColor: theme.danger, outlineOffset: 2}] as any}>
      {children}
    </AnimatedPressable>
  );
}
