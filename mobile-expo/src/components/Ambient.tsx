import { StyleSheet, View } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { colors } from '../theme/tokens';

// Soft light behind the document. One hue, drawn once and never animated.
export function Ambient() {
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.night, pointerEvents: 'none' }]}>
      <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 100 100">
        <Defs>
          <RadialGradient id="main" cx="78" cy="26" rx="70" ry="38" gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor={colors.glow} stopOpacity="1" />
            <Stop offset="0.5" stopColor={colors.glow} stopOpacity="0.45" />
            <Stop offset="1" stopColor={colors.glow} stopOpacity="0" />
          </RadialGradient>
          <RadialGradient id="soft" cx="0" cy="70" rx="60" ry="34" gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor={colors.glowSoft} stopOpacity="0.9" />
            <Stop offset="1" stopColor={colors.glowSoft} stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Rect width="100" height="100" fill="url(#main)" />
        <Rect width="100" height="100" fill="url(#soft)" />
      </Svg>
    </View>
  );
}
