import { SchibstedGrotesk_400Regular } from '@expo-google-fonts/schibsted-grotesk/400Regular';
import { SchibstedGrotesk_500Medium } from '@expo-google-fonts/schibsted-grotesk/500Medium';
import { SchibstedGrotesk_700Bold } from '@expo-google-fonts/schibsted-grotesk/700Bold';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { View } from 'react-native';
import { StoreProvider } from '../lib/store';
import { colors } from '../theme/tokens';

export default function RootLayout() {
  const [loaded, failed] = useFonts({ SchibstedGrotesk_400Regular, SchibstedGrotesk_500Medium, SchibstedGrotesk_700Bold });
  if (!loaded && !failed) return <View style={{ flex: 1, backgroundColor: colors.night }} />;
  return (
    <StoreProvider>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.night } }}>
        <Stack.Screen name="index" options={{ title: 'PDF Studio Pro' }} />
        <Stack.Screen name="document/[id]" options={{ title: 'Document' }} />
      </Stack>
    </StoreProvider>
  );
}
