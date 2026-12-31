import {useEffect, useState} from 'react';
import {BackHandler, KeyboardAvoidingView, ScrollView, View, useWindowDimensions} from 'react-native';
import {Gesture, GestureDetector} from 'react-native-gesture-handler';
import Animated, {Easing, FadeIn, FadeOut, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming} from 'react-native-reanimated';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {scheduleOnRN} from 'react-native-worklets';

import {createStore} from '@/lib/store';
import {useTheme} from '@/lib/theme';

import {PasswordPrompt} from './password-prompt';
import {Tap} from './tap';
import {Txt} from './text';
import {Bone, Glass} from './ui';

const sheet = createStore<{key: number; content: React.ReactNode} | null>(null);
let keys = 0;
export const openSheet = (content: React.ReactNode) => sheet.set({key: ++keys, content});
export const closeSheet = () => sheet.set(null);

const toast = createStore<{key: number; text: string} | null>(null);
let timer: ReturnType<typeof setTimeout>;
export function say(text: string) {
  toast.set({key: ++keys, text});
  clearTimeout(timer);
  timer = setTimeout(() => toast.set(null), Math.max(2600, text.length * 70));
}
/** Shows why something did not work. Use it at the end of every action that can fail. */
export const sayError = (error: unknown) => say(error instanceof Error && error.message ? error.message : 'That did not work. Try again.');

const busy = createStore<{text: string} | null>(null);
/** Runs something that takes a moment, says what it is doing, and says so if it fails. */
export async function working<T>(text: string, run: () => Promise<T>): Promise<T | null> {
  if (busy.get()) { say('One moment, still finishing the last thing.'); return null; }
  busy.set({text});
  try {
    return await run();
  } catch (error) {
    busy.set(null);
    sayError(error);
    return null;
  } finally {
    busy.set(null);
  }
}

export function Sheet({content, onClose}: {content: React.ReactNode; onClose: () => void}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const {height} = useWindowDimensions();
  const still = useReducedMotion();
  const [tall, setTall] = useState(0);
  const y = useSharedValue(still ? 0 : height);
  useEffect(() => {
    y.set(withTiming(0, {duration: still ? 0 : 240, easing: Easing.out(Easing.cubic)}));
    const back = BackHandler.addEventListener('hardwareBackPress', () => { onClose(); return true; });
    return () => back.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [still, y]);
  const drag = Gesture.Pan()
    .onUpdate(event => { y.set(Math.max(0, event.translationY)); })
    .onEnd(event => {
      if (event.translationY > 96 || event.velocityY > 800) scheduleOnRN(onClose);
      else y.set(withTiming(0, {duration: 200}));
    });
  const moved = useAnimatedStyle(() => ({transform: [{translateY: y.get()}]}));
  return (
    <View style={{position: 'absolute', inset: 0}} accessibilityViewIsModal aria-modal>
      <Animated.View entering={FadeIn.duration(200)} style={{position: 'absolute', inset: 0}}>
        <Tap label="Close" onPress={onClose} style={{flex: 1, backgroundColor: theme.scrim}} />
      </Animated.View>
      <KeyboardAvoidingView behavior="padding" pointerEvents="box-none" style={{flex: 1, justifyContent: 'flex-end'}}>
        <Animated.View style={[{width: '100%', maxWidth: 560, alignSelf: 'center'}, moved]} onLayout={event => setTall(event.nativeEvent.layout.height)}>
          <Glass tone={theme.card + 'e6'} style={{borderTopLeftRadius: 32, borderTopRightRadius: 32, borderBottomWidth: 0, maxHeight: height * 0.88}}>
            <GestureDetector gesture={drag}>
              <View style={{height: 24, alignItems: 'center', justifyContent: 'center'}} accessible={false}>
                <View style={{width: 40, height: 4, borderRadius: 2, backgroundColor: theme.muted, opacity: 0.5}} />
              </View>
            </GestureDetector>
            <ScrollView keyboardShouldPersistTaps="handled" scrollEnabled={tall > height * 0.8} contentContainerStyle={{padding: 16, paddingTop: 0, paddingBottom: insets.bottom + 16}}>
              {content}
            </ScrollView>
          </Glass>
        </Animated.View>
      </KeyboardAvoidingView>
    </View>
  );
}

export function Overlay() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const open = sheet.useValue();
  const said = toast.useValue();
  const job = busy.useValue();
  const note = job ? {key: 0, text: job.text} : said;
  return (
    <>
      {open && <Sheet key={open.key} content={open.content} onClose={closeSheet} />}
      <PasswordPrompt />
      {note && (
        <Animated.View key={note.key} entering={FadeIn.duration(200)} exiting={FadeOut.duration(150)} pointerEvents="none" style={{position: 'absolute', left: 16, right: 16, top: insets.top + 72, alignItems: 'center'}}>
          <Glass tone={theme.card + 'e6'} style={{borderRadius: 24, paddingHorizontal: 16, paddingVertical: 12, maxWidth: 480, flexDirection: 'row', alignItems: 'center', gap: 8}} accessibilityLiveRegion="polite" role="status">
            {job && <Bone width={8} height={8} radius={4} color={theme.action} />}
            <Txt kind="strong" style={{textAlign: 'center', flexShrink: 1}}>{note.text}</Txt>
          </Glass>
        </Animated.View>
      )}
    </>
  );
}
