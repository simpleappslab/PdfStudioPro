import * as DocumentPicker from 'expo-document-picker';
import { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { PrimaryButton } from '../components/PrimaryButton';
import { formatSize, PdfInfo, readPdfInfo } from '../lib/pdf';
import { colors, radius, space, type } from '../theme/tokens';

type State =
  | { kind: 'empty' }
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'success'; info: PdfInfo };

export default function Home() {
  const [state, setState] = useState<State>({ kind: 'empty' });

  async function openPdf() {
    // Picker cancelled: stay on the current state, no error.
    const result = await DocumentPicker.getDocumentAsync({
      type: 'application/pdf',
      copyToCacheDirectory: true,
    });
    if (result.canceled || result.assets.length === 0) return;

    const asset = result.assets[0];
    setState({ kind: 'loading' });
    try {
      const info = await readPdfInfo(asset.uri, asset.name);
      setState({ kind: 'success', info });
    } catch {
      setState({
        kind: 'error',
        message: 'This file could not be opened. It may be damaged or password protected.',
      });
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text style={type.title}>Open a PDF</Text>
      <Text style={type.label}>Files stay on this device.</Text>

      <View style={styles.panel}>
        {state.kind === 'empty' && (
          <>
            <Text style={type.body}>No file open yet.</Text>
            <Text style={type.label}>Choose a PDF to see its pages and size.</Text>
          </>
        )}

        {state.kind === 'loading' && (
          <View style={styles.row} accessibilityLiveRegion="polite">
            <ActivityIndicator color={colors.brand} />
            <Text style={type.body}>Reading file…</Text>
          </View>
        )}

        {state.kind === 'error' && (
          <Text style={[type.body, { color: colors.error }]} accessibilityLiveRegion="assertive">
            {state.message}
          </Text>
        )}

        {state.kind === 'success' && (
          <>
            <Text style={type.body} numberOfLines={2}>{state.info.name}</Text>
            <Text style={type.label}>
              {state.info.pages} {state.info.pages === 1 ? 'page' : 'pages'} · {formatSize(state.info.sizeBytes)}
            </Text>
          </>
        )}
      </View>

      <PrimaryButton
        label={state.kind === 'loading' ? 'Reading…' : 'Choose PDF'}
        onPress={openPdf}
        disabled={state.kind === 'loading'}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, gap: space.md, backgroundColor: colors.bg, flexGrow: 1 },
  panel: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.lg,
    gap: space.sm,
    minHeight: 120,
    justifyContent: 'center',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
});
