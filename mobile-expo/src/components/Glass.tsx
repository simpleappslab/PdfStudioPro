import { BlurView } from 'expo-blur';
import { ReactNode, useEffect, useState } from 'react';
import { AccessibilityInfo, Platform, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { glass, radius } from '../theme/tokens';

function useReduceTransparency() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    void AccessibilityInfo.isReduceTransparencyEnabled().then(setReduce);
    const listener = AccessibilityInfo.addEventListener('reduceTransparencyChanged', setReduce);
    return () => listener.remove();
  }, []);
  return reduce;
}

// Frosted panel. Android and "reduce transparency" get a solid panel, because live blur can slow scrolling there.
export function Glass({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const solid = useReduceTransparency() || Platform.OS === 'android';
  const web = Platform.OS === 'web'
    ? ({ backdropFilter: `blur(${glass.blur}px)`, WebkitBackdropFilter: `blur(${glass.blur}px)` } as unknown as ViewStyle)
    : null;
  return (
    <View style={[styles.panel, { backgroundColor: solid ? glass.solid : Platform.OS === 'web' ? glass.fill : 'transparent' }, web, style]}>
      {Platform.OS === 'ios' && !solid ? (
        <>
          <BlurView intensity={40} tint="dark" style={StyleSheet.absoluteFill} />
          <View style={[StyleSheet.absoluteFill, { backgroundColor: glass.fill }]} />
        </>
      ) : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { borderRadius: radius.panel, borderWidth: 1, borderColor: glass.edge, overflow: 'hidden' },
});
