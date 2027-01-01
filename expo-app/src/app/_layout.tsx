import {Caveat_600SemiBold} from '@expo-google-fonts/caveat';
import {Figtree_400Regular, Figtree_500Medium, Figtree_600SemiBold, Figtree_700Bold, useFonts} from '@expo-google-fonts/figtree';
import {Stack} from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import {StatusBar} from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import {useEffect, useState} from 'react';
import {View} from 'react-native';
import {GestureHandlerRootView} from 'react-native-gesture-handler';

import {Lock} from '@/components/lock';
import {Overlay} from '@/components/overlay';
import {EngineHosts} from '@/engine';
import {tidy, watchMemory} from '@/lib/cache';
import {useIncoming} from '@/lib/incoming';
import {loadLibrary} from '@/lib/library';
import {loadSettings} from '@/lib/settings';
import {useTheme} from '@/lib/theme';

export {Problem as ErrorBoundary} from '@/components/problem';

SplashScreen.preventAutoHideAsync();

function Incoming() { useIncoming(); return null; }

export default function RootLayout() {
  const theme = useTheme();
  const [fonts, fontError] = useFonts({Figtree_400Regular, Figtree_500Medium, Figtree_600SemiBold, Figtree_700Bold, Caveat_600SemiBold});
  const [settled, setSettled] = useState(false);
  const ready = (fonts || !!fontError) && settled;
  useEffect(() => {
    loadSettings().then(() => setSettled(true));
    loadLibrary().then(tidy).catch(() => {});
    return watchMemory();
  }, []);
  useEffect(() => { if (ready) SplashScreen.hideAsync(); }, [ready]);
  useEffect(() => { SystemUI.setBackgroundColorAsync(theme.background); }, [theme.background]);
  if (!ready) return null;
  return (
    <GestureHandlerRootView style={{flex: 1, backgroundColor: theme.background}}>
      <View style={{flex: 1}}>
        <EngineHosts />
        <Incoming />
        <Stack screenOptions={{headerShown: false, contentStyle: {backgroundColor: theme.background}}}>
          <Stack.Screen name="scan" options={{animation: 'slide_from_bottom'}} />
          <Stack.Screen name="account" options={{animation: 'slide_from_bottom'}} />
        </Stack>
        <Overlay />
        <Lock />
      </View>
      <StatusBar style={theme.dark ? 'light' : 'dark'} />
    </GestureHandlerRootView>
  );
}
