import type {ErrorBoundaryProps} from 'expo-router';
import {View} from 'react-native';

import {useTheme} from '@/lib/theme';

import {Txt} from './text';
import {Button} from './ui';

/** Shown in place of a screen that stopped working. */
export function Problem({retry}: ErrorBoundaryProps) {
  const theme = useTheme();
  return (
    <View style={{flex: 1, justifyContent: 'center', padding: 24, gap: 16, backgroundColor: theme.background}}>
      <Txt kind="title" accessibilityRole="header">This screen stopped</Txt>
      <Txt color={theme.muted}>Your PDFs are safe on this phone. Try the screen again, or close the app and open it.</Txt>
      <Button onPress={retry}>Try again</Button>
    </View>
  );
}
