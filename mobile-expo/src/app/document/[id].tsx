import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, Animated, BackHandler, Image, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ambient } from '../../components/Ambient';
import { Glass } from '../../components/Glass';
import { Drawing, SignaturePad, toSignature } from '../../components/SignaturePad';
import { DockItem, IconButton, Label, Primary, Sheet } from '../../components/ui';
import PdfView from '../../dom/PdfView';
import { toBase64 } from '../../lib/base64';
import { Mark, Tool, newId } from '../../lib/marks';
import { applyMarks } from '../../lib/pdf';
import { readDoc, shareDoc } from '../../lib/storage';
import { explain, useStore } from '../../lib/store';
import type { Start } from '../../lib/useImport';
import { colors, font, glass, motion, radius, space } from '../../theme/tokens';

const hints: Record<Tool, string> = {
  text: 'Tap the page where you want to type',
  highlight: 'Drag across words to highlight. Scroll with two fingers.',
  draw: 'Draw with one finger. Scroll with two.',
};

export default function DocumentScreen() {
  const { id, start } = useLocalSearchParams<{ id: string; start?: Start }>();
  const { docs, ready, update, save, signature, setSignature } = useStore();
  const entry = docs.find(doc => doc.id === id);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const top = Math.max(insets.top, space.sm);
  const bottom = Math.max(insets.bottom, space.md);

  const bytes = useRef<Uint8Array | null>(null);
  const [data, setData] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [history, setHistory] = useState<Mark[][]>([]);
  const [tool, setTool] = useState<Tool | null>(start === 'text' || start === 'highlight' || start === 'draw' ? start : null);
  const [sheet, setSheet] = useState<'sign' | 'pages' | 'leave' | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [thumbs, setThumbs] = useState<Record<number, string>>({});
  const [goTo, setGoTo] = useState({ page: entry?.page ?? 1, key: 0 });
  const [place, setPlace] = useState({ page: entry?.page ?? 1, middle: 0.4 });
  const [stroking, setStroking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!ready || !id) return;
    let live = true;
    readDoc(id).then(content => {
      if (!live) return;
      bytes.current = content;
      setData(toBase64(content));
      update(id, { opened: Date.now() });
    }).catch(() => { if (live) setFailed('This PDF is no longer on this phone. Open it again from your files.'); });
    return () => { live = false; };
  }, [id, ready]);

  // ---- Controls: hide while reading, come back on a tap ----
  const [visible, setVisible] = useState(true);
  const [reader, setReader] = useState(false);
  const [still, setStill] = useState(false);
  const [touched, setTouched] = useState(0);
  const resting = loaded && !tool && !sheet && !selected && !saving && !notice && !reader;
  const shown = !stroking && (visible || !resting);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setStill);
    if (Platform.OS === 'web') {
      // Browsers cannot report a screen reader, so any key press brings the controls back.
      const wake = () => { setVisible(true); setTouched(n => n + 1); };
      window.addEventListener('keydown', wake);
      return () => window.removeEventListener('keydown', wake);
    }
    void AccessibilityInfo.isScreenReaderEnabled().then(setReader);
    const listener = AccessibilityInfo.addEventListener('screenReaderChanged', setReader);
    return () => listener.remove();
  }, []);
  useEffect(() => {
    if (!resting || !visible) return;
    const timer = setTimeout(() => setVisible(false), motion.hideAfter);
    return () => clearTimeout(timer);
  }, [resting, visible, touched]);
  useEffect(() => { if (!resting) setVisible(true); }, [resting]);
  const fade = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    Animated.timing(fade, { toValue: shown ? 1 : 0, duration: still ? 0 : motion.quick, useNativeDriver: Platform.OS !== 'web' }).start();
  }, [shown, still, fade]);
  const slide = (distance: number) => ({
    opacity: fade,
    transform: [{ translateY: fade.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] }) }],
  });

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  // ---- Marks ----
  const change = useCallback((next: (now: Mark[]) => Mark[]) => {
    setMarks(now => { setHistory(past => [...past.slice(-49), now]); return next(now); });
  }, []);
  const real = useMemo(() => marks.filter(mark => mark.type !== 'text' || mark.text.trim()), [marks]);
  const dirty = real.length > 0;
  const active = marks.find(mark => mark.id === selected);
  const select = (next: string | null) => {
    // An empty text box disappears when you leave it.
    if (!next) { setMarks(now => now.filter(mark => mark.type !== 'text' || mark.text.trim())); Keyboard.dismiss(); }
    setSelected(next);
  };
  const edit = (patch: (mark: Mark) => Mark) => change(now => now.map(mark => (mark.id === selected ? patch(mark) : mark)));
  const resize = (by: number) => edit(mark => {
    if (mark.type === 'text') return { ...mark, size: Math.min(0.2, Math.max(0.02, mark.size * by)) };
    if (mark.type === 'sign') return { ...mark, w: Math.min(0.9, Math.max(0.12, mark.w * by)) };
    return mark;
  });
  const undo = () => {
    const before = history[history.length - 1];
    if (!before) return;
    setHistory(history.slice(0, -1));
    setMarks(before);
    setSelected(null);
  };
  const choose = (next: Tool) => { select(null); setTool(tool === next ? null : next); setTouched(n => n + 1); };

  async function store(): Promise<boolean> {
    if (!id || !bytes.current) return false;
    select(null);
    setSaving(true);
    try {
      const next = await applyMarks(bytes.current, real);
      await save(id, next);
      bytes.current = next;
      setGoTo({ page: place.page, key: goTo.key + 1 });
      setData(toBase64(next));
      setMarks([]);
      setHistory([]);
      setTool(null);
      setNotice('Saved on this phone');
      return true;
    } catch (error) {
      setNotice(explain(error));
      return false;
    } finally {
      setSaving(false);
    }
  }
  async function share() {
    if (!bytes.current || !entry) return;
    try { setNotice(await shareDoc(entry.name, bytes.current)); } catch (error) { setNotice(explain(error)); }
  }

  const leave = useCallback(() => {
    if (id) update(id, { page: place.page });
    if (router.canGoBack()) router.back(); else router.replace('/');
  }, [id, place.page, router, update]);
  const back = useCallback(() => {
    if (sheet) setSheet(null); else if (dirty) setSheet('leave'); else leave();
    return true;
  }, [sheet, dirty, leave]);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const listener = BackHandler.addEventListener('hardwareBackPress', back);
    return () => listener.remove();
  }, [back]);

  // ---- Signature ----
  const [lines, setLines] = useState<Drawing>([]);
  const [ink, setInk] = useState<string>(colors.ink);
  const placeSignature = (from = toSignature(lines, ink)) => {
    if (!from) { setNotice('Draw your signature first'); return; }
    setSignature(from);
    const mark: Mark = { id: newId(), type: 'sign', page: place.page, x: 0.3, y: Math.min(0.85, place.middle), w: 0.4, ratio: from.ratio, strokes: from.strokes, color: from.color };
    change(now => [...now, mark]);
    setLines([]);
    setTool(null);
    setSheet(null);
    setSelected(mark.id);
  };

  const problem = failed ?? (ready && !entry && !data ? 'This PDF is no longer on this phone. Open it again from your files.' : null);

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: entry?.name ?? 'Document', gestureEnabled: !dirty }} />
      <StatusBar style="light" hidden={!shown} animated />
      <Ambient />

      {data && !problem ? (
        <PdfView
          dom={{ style: styles.pdf, containerStyle: styles.pdf, scrollEnabled: true, contentInsetAdjustmentBehavior: 'never', overScrollMode: 'never' }}
          data={data} marks={marks} tool={tool} selected={selected} top={top} bottom={bottom + space.lg} goTo={goTo}
          onReady={async () => { setLoaded(true); if (start === 'sign' || start === 'pages') { setSheet(start); router.setParams({ start: undefined }); } }}
          onFail={async reason => setFailed(reason === 'password' ? 'This PDF has a password. Remove the password, then open it again.' : 'This file could not be shown. It may be damaged.')}
          onTap={async () => setVisible(now => !now)}
          onScroll={async () => { if (resting) setVisible(false); }}
          onPlace={async (page, middle) => setPlace({ page, middle })}
          onThumb={async (page, image, ratio) => { setThumbs(now => ({ ...now, [page]: image })); if (page === 1 && id) update(id, { thumb: image, ratio }); }}
          onStroke={async now => setStroking(now)}
          onAdd={async mark => { change(now => [...now, mark]); if (mark.type === 'text') setSelected(mark.id); }}
          onMove={async (markId, x, y) => change(now => now.map(mark => (mark.id === markId && (mark.type === 'text' || mark.type === 'sign') ? { ...mark, x, y } : mark)))}
          onSelect={async next => select(next)}
        />
      ) : null}

      {!loaded && !problem ? <View style={styles.center} role="status" aria-live="polite"><ActivityIndicator color={colors.white} /><Label color={colors.white}>Opening your PDF</Label></View> : null}
      {problem ? (
        <View style={styles.center}>
          <Label size={24} weight="bold" color={colors.white} heading>Can’t open this PDF</Label>
          <Label color={colors.onGlassMuted} style={{ textAlign: 'center' }}>{problem}</Label>
          <Primary label="Back to Home" onPress={() => router.replace('/')} />
        </View>
      ) : null}

      {!problem ? (
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[StyleSheet.absoluteFill, styles.passThrough]}>
          <View aria-hidden={!shown} style={[styles.controls, shown ? styles.passThrough : styles.untouchable]} onTouchStart={() => setTouched(n => n + 1)}>
            <Animated.View style={[styles.topBar, { top }, slide(-32)]}>
              <Glass style={styles.topGlass}>
                <IconButton icon="back" label="Back" plain onPress={back} />
                <View style={{ flex: 1 }}>
                  <Label weight="bold" color={colors.white} lines={1}>{entry?.name ?? ''}</Label>
                  <Label size={13} color={colors.onGlassMuted}>{entry ? `Page ${place.page} of ${entry.pages}` : ''}</Label>
                </View>
                {history.length ? <IconButton icon="undo" label="Undo" plain onPress={undo} /> : null}
                <Primary label={saving ? 'Saving' : dirty ? 'Save' : 'Share'} disabled={saving || !loaded} onPress={() => void (dirty ? store() : share())} />
              </Glass>
            </Animated.View>

            <Animated.View style={[styles.dock, { bottom }, slide(32)]}>
              <Glass style={styles.dockGlass}>
                {notice ? <View role="status" aria-live="polite" style={styles.hint}><Label size={14} weight="medium" color={colors.white}>{notice}</Label></View> : null}
                {active?.type === 'text' ? (
                  <TextInput value={active.text} autoFocus placeholder="Type your text" placeholderTextColor={colors.onGlassQuiet} aria-label="Text on the page"
                    onChangeText={text => setMarks(now => now.map(mark => (mark.id === active.id && mark.type === 'text' ? { ...mark, text } : mark)))}
                    onSubmitEditing={() => select(null)} returnKeyType="done" style={styles.input} />
                ) : null}
                {active ? (
                  <View style={styles.options}>
                    <IconButton icon="minus" label="Smaller" onPress={() => resize(1 / 1.15)} />
                    <IconButton icon="plus" label="Larger" onPress={() => resize(1.15)} />
                    {active.type === 'text' ? (
                      <Pressable role="button" aria-label="Bold" aria-pressed={active.bold} onPress={() => edit(mark => (mark.type === 'text' ? { ...mark, bold: !mark.bold } : mark))}
                        style={[styles.bold, active.bold && { backgroundColor: colors.white }]}><Label size={18} weight="bold" color={active.bold ? colors.brandDeep : colors.white}>B</Label></Pressable>
                    ) : null}
                    <IconButton icon="trash" label="Delete" color={colors.danger} onPress={() => { change(now => now.filter(mark => mark.id !== selected)); setSelected(null); }} />
                    <View style={{ flex: 1 }} />
                    <Primary label="Done" onPress={() => select(null)} />
                  </View>
                ) : (
                  <>
                    {tool && !notice ? <View style={styles.hint}><Label size={14} weight="medium" color={colors.white}>{hints[tool]}</Label></View> : null}
                    <View style={styles.tools}>
                      <DockItem icon="text" label="Text" active={tool === 'text'} onPress={() => choose('text')} />
                      <DockItem icon="highlight" label="Highlight" active={tool === 'highlight'} onPress={() => choose('highlight')} />
                      <DockItem icon="edit" label="Draw" active={tool === 'draw'} onPress={() => choose('draw')} />
                      <DockItem icon="sign" label="Sign" onPress={() => { setTool(null); setSheet('sign'); }} />
                      <DockItem icon="pages" label="Pages" onPress={() => { setTool(null); setSheet('pages'); }} />
                    </View>
                  </>
                )}
              </Glass>
            </Animated.View>
          </View>
        </KeyboardAvoidingView>
      ) : null}

      {sheet === 'sign' ? (
        <Sheet title="Your signature" bottom={bottom} onClose={() => setSheet(null)}>
          <View>
            <SignaturePad lines={lines} color={ink} onChange={setLines} />
            {lines.length ? <Pressable role="button" onPress={() => setLines([])} style={styles.clear}><Label size={15} weight="bold" color={colors.brand}>Clear</Label></Pressable> : null}
          </View>
          <View style={styles.inkRow}>
            <Label size={14} color={colors.white} style={{ flex: 1 }}>Never leaves this phone</Label>
            {[[colors.ink, 'Black ink'], ['#1f4fbf', 'Blue ink']].map(([value, name]) => (
              <Pressable key={value} role="radio" aria-label={name} aria-checked={ink === value} onPress={() => setInk(value)} style={styles.swatch}>
                <View style={[styles.ring, ink === value && { borderColor: colors.white }]}><View style={[styles.ink, { backgroundColor: value }]} /></View>
              </Pressable>
            ))}
          </View>
          <Primary tall label={`Place on page ${place.page}`} onPress={() => placeSignature()} disabled={!lines.length} />
          {signature && !lines.length ? (
            <Pressable role="button" onPress={() => placeSignature(signature)} style={styles.again}><Label weight="bold" color={colors.white}>Use my last signature</Label></Pressable>
          ) : null}
        </Sheet>
      ) : null}

      {sheet === 'pages' && entry ? (
        <Sheet title="Pages" bottom={bottom} onClose={() => setSheet(null)}>
          <ScrollView contentContainerStyle={styles.grid}>
            {Array.from({ length: entry.pages }, (_, i) => i + 1).map(page => (
              <Pressable key={page} role="button" aria-label={`Go to page ${page}`} onPress={() => { setGoTo({ page, key: goTo.key + 1 }); setSheet(null); }} style={styles.cell}>
                {thumbs[page] ? <Image source={{ uri: thumbs[page] }} style={[styles.cellPage, page === place.page && styles.cellNow]} resizeMode="contain" alt="" /> : <View style={[styles.cellPage, page === place.page && styles.cellNow]} />}
                <Label size={13} weight={page === place.page ? 'bold' : 'medium'} color={colors.white}>{String(page)}</Label>
              </Pressable>
            ))}
          </ScrollView>
        </Sheet>
      ) : null}

      {sheet === 'leave' ? (
        <Sheet title="Save your changes?" bottom={bottom} onClose={() => setSheet(null)}>
          <Label color={colors.onGlassMuted} style={{ paddingHorizontal: space.sm }}>You added something to this PDF that isn’t saved yet.</Label>
          <Primary tall label="Save" onPress={async () => { setSheet(null); if (await store()) leave(); }} />
          <Pressable role="button" onPress={leave} style={styles.again}><Label weight="bold" color={colors.danger}>Leave without saving</Label></Pressable>
        </Sheet>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.night },
  pdf: { flex: 1, backgroundColor: 'transparent' },
  center: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: space.md, padding: space.xl },
  controls: { flex: 1 },
  // Touches between the bars reach the page; hidden bars take no touches at all.
  passThrough: { pointerEvents: 'box-none' },
  untouchable: { pointerEvents: 'none' },
  topBar: { position: 'absolute', left: space.md, right: space.md },
  topGlass: { height: 64, flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.sm },
  dock: { position: 'absolute', left: space.md, right: space.md },
  dockGlass: { padding: space.sm, gap: space.sm },
  tools: { flexDirection: 'row' },
  hint: { minHeight: 32, justifyContent: 'center', alignItems: 'center', paddingHorizontal: space.sm },
  options: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  bold: { width: 48, height: 48, borderRadius: radius.control, backgroundColor: glass.control, alignItems: 'center', justifyContent: 'center' },
  input: { height: 48, borderRadius: radius.control, backgroundColor: glass.control, color: colors.white, fontFamily: font.regular, fontSize: 16, paddingHorizontal: space.md },
  clear: { position: 'absolute', right: 0, top: 0, height: 48, justifyContent: 'center', paddingHorizontal: space.md },
  inkRow: { flexDirection: 'row', alignItems: 'center', paddingLeft: space.sm },
  swatch: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  ring: { width: 32, height: 32, borderRadius: 16, borderWidth: 2, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  ink: { width: 20, height: 20, borderRadius: 10, borderWidth: 1, borderColor: 'rgba(255,255,255,0.5)' },
  again: { height: 48, alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: '33.33%', alignItems: 'center', gap: space.xs, padding: space.sm },
  cellPage: { width: '100%', aspectRatio: 0.7, borderRadius: 4, backgroundColor: colors.white, borderWidth: 3, borderColor: 'transparent' },
  cellNow: { borderColor: colors.glow },
});
