import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ambient } from '../components/Ambient';
import { Glass } from '../components/Glass';
import { Icon, IconName } from '../components/Icon';
import { DockItem, Label, Primary, Sheet } from '../components/ui';
import { formatSize } from '../lib/pdf';
import { readDoc, shareDoc } from '../lib/storage';
import { DocEntry, ago, explain, useStore } from '../lib/store';
import { Start, useImport } from '../lib/useImport';
import { colors, radius, space } from '../theme/tokens';

const pageCount = (n: number) => `${n} ${n === 1 ? 'page' : 'pages'}`;

export default function Home() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { docs, ready, remove } = useStore();
  const { busy, error, setError, open, merge, photos, scan, sample } = useImport();
  const [tools, setTools] = useState(false);
  const [choices, setChoices] = useState<DocEntry | null>(null);
  const latest = docs[0];
  const top = Math.max(insets.top, space.md) + space.sm;
  const bottom = Math.max(insets.bottom, space.lg);

  const show = (id: string, start?: Start) => router.push({ pathname: '/document/[id]', params: start ? { id, start } : { id } });
  // A tool works on the document in front of you; with none yet, it asks for one.
  const use = (start: Start) => { setTools(false); if (latest) show(latest.id, start); else void open(start); };
  const pick = (action: () => Promise<void>) => { setTools(false); void action(); };

  const all: [IconName, string, string, () => void][] = [
    ['merge', 'Merge PDFs', 'Join two or more into one', () => pick(merge)],
    ['image', 'Photos to PDF', 'One picture on each page', () => pick(photos)],
    ['text', 'Add text', 'Type anywhere on a page', () => use('text')],
    ['highlight', 'Highlight', 'Mark the lines that matter', () => use('highlight')],
    ['edit', 'Draw', 'Write or sketch with a finger', () => use('draw')],
    ['pages', 'Go to a page', 'See every page at once', () => use('pages')],
  ];

  return (
    <View style={styles.screen}>
      <Ambient />
      <ScrollView contentContainerStyle={{ flexGrow: 1 }} showsVerticalScrollIndicator={false}>
        <View style={[styles.hero, { paddingTop: top }]}>
          <Label weight="medium" color={colors.white}>PDF Studio Pro</Label>
          {latest ? (
            <>
              <Label size={40} weight="bold" color={colors.white} lines={2} heading style={styles.title}>{latest.name}</Label>
              <View style={styles.preview}>
                {latest.thumb ? <Image source={{ uri: latest.thumb }} style={[styles.previewImage, { aspectRatio: latest.ratio ?? 0.7 }]} resizeMode="cover" alt="" /> : null}
              </View>
              <Glass style={styles.bar}>
                <View style={{ flex: 1 }}>
                  <Label weight="bold" color={colors.white}>{`Page ${latest.page} of ${latest.pages}`}</Label>
                  <Label size={14} color={colors.onGlassMuted}>{`Opened ${ago(latest.opened).toLowerCase()}`}</Label>
                </View>
                <Primary label="Continue" onPress={() => show(latest.id)} />
              </Glass>
            </>
          ) : (
            <View style={styles.empty}>
              <Label size={40} weight="bold" color={colors.white} heading style={styles.title}>Read, mark and sign your PDFs</Label>
              <Label color={colors.onGlassMuted}>Your files stay on this phone. Nothing is uploaded.</Label>
              <View style={styles.emptyActions}>
                <Primary label="Open a PDF" onPress={() => void open()} disabled={!ready || !!busy} />
                <Pressable role="button" onPress={() => void sample()} disabled={!ready || !!busy} style={styles.quiet}>
                  <Label weight="bold" color={colors.white}>Try a sample</Label>
                </Pressable>
              </View>
            </View>
          )}
        </View>

        <View style={[styles.sheet, { paddingBottom: bottom + 88 }]}>
          <View style={styles.tools}>
            <Tool icon="sign" label="Sign" onPress={() => use('sign')} />
            <Tool icon="text" label="Add text" onPress={() => use('text')} />
            <Tool icon="merge" label="Merge" onPress={() => void merge()} />
            <Tool icon="tools" label="All tools" onPress={() => setTools(true)} />
          </View>
          <View>
            <View style={styles.recentHead}>
              <Label size={20} weight="bold" heading>Recent</Label>
              <Label size={13} color={colors.muted}>Only on this phone</Label>
            </View>
            {docs.length ? docs.map(doc => (
              <View key={doc.id} style={styles.row}>
                <Pressable role="button" aria-label={`Open ${doc.name}`} onPress={() => show(doc.id)} style={({ pressed }) => [styles.file, pressed && { opacity: 0.6 }]}>
                  {doc.thumb ? <Image source={{ uri: doc.thumb }} style={styles.thumb} resizeMode="contain" alt="" /> : <View style={styles.thumb} />}
                  <View style={{ flex: 1 }}>
                    <Label weight="bold" lines={1}>{doc.name}</Label>
                    <Label size={14} color={colors.muted} lines={1}>{`${ago(doc.opened)}, ${pageCount(doc.pages)}, ${formatSize(doc.size)}`}</Label>
                  </View>
                </Pressable>
                <Pressable role="button" aria-label={`Choices for ${doc.name}`} onPress={() => setChoices(doc)} style={styles.more}><Icon name="more" color={colors.muted} /></Pressable>
              </View>
            )) : <Label color={colors.muted} style={{ paddingTop: space.sm }}>PDFs you open will be listed here.</Label>}
          </View>
        </View>
      </ScrollView>

      <Glass style={[styles.tabs, { bottom }]}>
        <DockItem icon="home" label="Home" active onPress={() => undefined} />
        <DockItem icon="open" label="Open" onPress={() => void open()} />
        <DockItem icon="scan" label="Scan" onPress={() => void scan()} />
      </Glass>

      {tools ? (
        <Sheet title="All tools" bottom={bottom} onClose={() => setTools(false)}>
          <ScrollView>
            {all.map(([icon, name, note, run]) => (
              <Pressable key={name} role="button" onPress={run} style={({ pressed }) => [styles.toolRow, pressed && { opacity: 0.6 }]}>
                <Icon name={icon} color={colors.white} />
                <View style={{ flex: 1 }}>
                  <Label weight="bold" color={colors.white}>{name}</Label>
                  <Label size={14} color={colors.onGlassMuted}>{note}</Label>
                </View>
              </Pressable>
            ))}
          </ScrollView>
        </Sheet>
      ) : null}

      {choices ? (
        <Sheet title={choices.name} bottom={bottom} onClose={() => setChoices(null)}>
          <Primary label="Share" onPress={async () => {
            try { setError(await shareDoc(choices.name, await readDoc(choices.id))); } catch (problem) { setError(explain(problem)); }
            setChoices(null);
          }} />
          <Pressable role="button" onPress={() => { void remove(choices.id); setChoices(null); }} style={styles.toolRow}>
            <Icon name="trash" color={colors.danger} />
            <View style={{ flex: 1 }}>
              <Label weight="bold" color={colors.danger}>Remove from this app</Label>
              <Label size={14} color={colors.onGlassMuted}>Changes saved only here are deleted too</Label>
            </View>
          </Pressable>
        </Sheet>
      ) : null}

      {busy || error ? (
        <Glass style={[styles.notice, { bottom: bottom + 80 }]}>
          {busy ? <ActivityIndicator color={colors.white} /> : null}
          <View style={{ flex: 1 }} role="status" aria-live="polite"><Label color={colors.white}>{busy ?? error}</Label></View>
          {error && !busy ? <Pressable role="button" onPress={() => setError(null)} style={styles.quiet}><Label weight="bold" color={colors.white}>Close</Label></Pressable> : null}
        </Glass>
      ) : null}
    </View>
  );
}

function Tool({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable role="button" onPress={onPress} style={({ pressed }) => [styles.tool, pressed && { opacity: 0.6 }]}>
      <View style={styles.toolIcon}><Icon name={icon} size={28} color={colors.brandDeep} /></View>
      <Label size={13} weight="medium">{label}</Label>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.night },
  hero: { minHeight: 440, paddingHorizontal: space.lg, paddingBottom: space.lg },
  title: { letterSpacing: -1.2, paddingTop: space.md, paddingBottom: space.md },
  preview: { flex: 1, minHeight: 208, borderRadius: radius.page, backgroundColor: colors.white, overflow: 'hidden', marginBottom: -56, boxShadow: '0px 24px 64px rgba(11,8,48,0.5)' },
  previewImage: { position: 'absolute', left: 0, right: 0, top: 0, width: '100%' },
  bar: { marginHorizontal: -space.sm, minHeight: 80, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingLeft: space.lg, paddingRight: space.md },
  empty: { flex: 1, justifyContent: 'center' },
  emptyActions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingTop: space.lg },
  quiet: { minHeight: 48, justifyContent: 'center', paddingHorizontal: space.md },
  sheet: { flexGrow: 1, backgroundColor: colors.white, borderTopLeftRadius: radius.panel, borderTopRightRadius: radius.panel, paddingHorizontal: space.lg, paddingTop: space.lg, gap: space.lg },
  tools: { flexDirection: 'row', justifyContent: 'space-between' },
  tool: { width: 72, alignItems: 'center', gap: space.sm },
  toolIcon: { width: 56, height: 56, borderRadius: radius.control, backgroundColor: colors.tint, alignItems: 'center', justifyContent: 'center' },
  recentHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingBottom: space.sm },
  row: { flexDirection: 'row', alignItems: 'center' },
  file: { flex: 1, minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: space.md },
  thumb: { width: 44, height: 56, borderRadius: 4, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white },
  more: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', marginRight: -12 },
  tabs: { position: 'absolute', left: space.md, right: space.md, height: 64, flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.md },
  toolRow: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.sm },
  notice: { position: 'absolute', left: space.md, right: space.md, minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingLeft: space.lg, paddingRight: space.sm, paddingVertical: space.sm },
});
