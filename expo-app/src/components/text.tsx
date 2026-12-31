import {Text, type TextProps} from 'react-native';

import {useTheme} from '@/lib/theme';

// The type scale. Large text is tighter, body text keeps a line height of 1.5.
const kinds = {
  title: {fontFamily: 'Figtree_700Bold', fontSize: 32, lineHeight: 40, letterSpacing: -0.96},
  headline: {fontFamily: 'Figtree_700Bold', fontSize: 24, lineHeight: 32, letterSpacing: -0.48},
  heading: {fontFamily: 'Figtree_600SemiBold', fontSize: 20, lineHeight: 28, letterSpacing: -0.3},
  name: {fontFamily: 'Figtree_600SemiBold', fontSize: 17, lineHeight: 24, letterSpacing: -0.09},
  body: {fontFamily: 'Figtree_400Regular', fontSize: 16, lineHeight: 24},
  strong: {fontFamily: 'Figtree_600SemiBold', fontSize: 16, lineHeight: 24},
  meta: {fontFamily: 'Figtree_500Medium', fontSize: 14, lineHeight: 21},
  label: {fontFamily: 'Figtree_600SemiBold', fontSize: 14, lineHeight: 20},
  tab: {fontFamily: 'Figtree_600SemiBold', fontSize: 12, lineHeight: 16},
} as const;

export function Txt({kind = 'body', color, style, ...props}: TextProps & {kind?: keyof typeof kinds; color?: string}) {
  const theme = useTheme();
  return (
    <Text maxFontSizeMultiplier={kind === 'tab' ? 1.2 : 1.5} accessibilityRole={kind === 'title' || kind === 'headline' || kind === 'heading' ? 'header' : undefined}
      {...props} style={[kinds[kind], {color: color ?? (kind === 'meta' ? theme.muted : theme.ink), fontVariant: ['tabular-nums']}, style]} />
  );
}
