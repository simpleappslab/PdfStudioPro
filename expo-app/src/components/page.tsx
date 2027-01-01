import {router} from 'expo-router';
import {useState} from 'react';
import {ScrollView, View, type ScrollViewProps} from 'react-native';
import Animated from 'react-native-reanimated';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {Defs, RadialGradient, Rect, Stop, Svg} from 'react-native-svg';

import {useTheme} from '@/lib/theme';

import {Txt} from './text';
import {Glass, IconButton} from './ui';

export const leave = () => router.canGoBack() ? router.back() : router.replace('/');

/** The soft light behind every screen. */
export function Backdrop({children}: {children: React.ReactNode}) {
  const theme = useTheme();
  return (
    <View style={{flex: 1, backgroundColor: theme.background}}>
      {!theme.contrast && (
        <Svg style={{position: 'absolute', top: 0, right: 0}} width={400} height={320} pointerEvents="none">
          <Defs><RadialGradient id="glow" cx="85%" cy="0%" rx="90%" ry="90%"><Stop offset="0" stopColor={theme.glow.slice(0, 7)} stopOpacity={parseInt(theme.glow.slice(7), 16) / 255} /><Stop offset="1" stopColor={theme.glow.slice(0, 7)} stopOpacity={0} /></RadialGradient></Defs>
          <Rect width={400} height={320} fill="url(#glow)" />
        </Svg>
      )}
      {children}
    </View>
  );
}

/** A tab screen. Its title turns into a glass bar once the large one has scrolled away. */
export function TabPage({title, hero, titleAt = 56, children, ...props}: ScrollViewProps & {title: string; hero?: React.ReactNode; titleAt?: number}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [scrolled, setScrolled] = useState(false);
  return (
    <Backdrop>
      <ScrollView {...props} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false} scrollEventThrottle={32}
        onScroll={event => { const now = event.nativeEvent.contentOffset.y > titleAt; if (now !== scrolled) setScrolled(now); }}
        contentContainerStyle={{paddingTop: hero ? 0 : insets.top + 16, paddingBottom: insets.bottom + 136}}>
        {hero}
        <View style={{paddingHorizontal: 16, width: '100%', maxWidth: 640, alignSelf: 'center'}}>
          {!hero && <View style={{minHeight: 48, justifyContent: 'center', paddingLeft: 8, marginBottom: 16}}><Txt kind="title">{title}</Txt></View>}
          {children}
        </View>
      </ScrollView>
      <Animated.View pointerEvents="none" aria-hidden={!scrolled} style={{position: 'absolute', top: 0, left: 0, right: 0, opacity: scrolled ? 1 : 0, transitionProperty: 'opacity', transitionDuration: 200}}>
        <Glass style={{paddingTop: insets.top, height: insets.top + 48, alignItems: 'center', justifyContent: 'center', borderWidth: 0, borderBottomWidth: theme.line || 1}}>
          <Txt kind="name">{title}</Txt>
        </Glass>
      </Animated.View>
    </Backdrop>
  );
}

/** The top of a screen opened from a file. */
export function Header({title, meta, onBack = leave, children, color}: {title: string; meta?: string; onBack?: () => void; children?: React.ReactNode; color?: string}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={{paddingTop: insets.top + 8, paddingLeft: 8, paddingRight: 16, paddingBottom: 8, flexDirection: 'row', alignItems: 'center', gap: 8, zIndex: 3}}>
      <IconButton icon="back" label="Back" onPress={onBack} color={color} />
      <View style={{flex: 1}}>
        <Txt kind="name" numberOfLines={1} color={color} role="heading">{title}</Txt>
        {!!meta && <Txt kind="meta" numberOfLines={1} color={color} accessibilityLiveRegion="polite">{meta}</Txt>}
      </View>
      {children}
    </View>
  );
}

/** A form-like screen with one main action kept within thumb reach. */
export function FormPage({title, meta, onBack, footer, children}: {title: string; meta?: string; onBack?: () => void; footer?: React.ReactNode; children: React.ReactNode}) {
  const insets = useSafeAreaInsets();
  return (
    <Backdrop>
      <Header title={title} meta={meta} onBack={onBack} />
      <ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}
        contentContainerStyle={{padding: 16, paddingBottom: footer ? 24 : insets.bottom + 32, gap: 16, width: '100%', maxWidth: 560, alignSelf: 'center'}}>
        {children}
      </ScrollView>
      {footer && <View style={{paddingHorizontal: 16, paddingTop: 8, paddingBottom: insets.bottom + 16, width: '100%', maxWidth: 560, alignSelf: 'center'}}>{footer}</View>}
    </Backdrop>
  );
}
