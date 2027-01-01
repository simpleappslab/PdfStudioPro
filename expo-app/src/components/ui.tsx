import {BlurView} from 'expo-blur';
import {useEffect, useState} from 'react';
import {TextInput, View, type TextInputProps, type ViewProps} from 'react-native';
import Animated, {cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming} from 'react-native-reanimated';

import {useTheme} from '@/lib/theme';

import {Icon, type IconName} from './icon';
import {felt, Tap, type TapProps} from './tap';
import {Txt} from './text';

const center = {alignItems: 'center', justifyContent: 'center'} as const;

/** The main action of a screen. `solid` is for tab screens, where the accent already marks Scan. */
export function Button({kind = 'accent', icon, children, style, small, ...props}: TapProps & {kind?: 'accent' | 'solid' | 'quiet' | 'light' | 'danger'; icon?: IconName; small?: boolean}) {
  const theme = useTheme();
  const [background, ink] = {
    accent: [theme.accent, theme.onAccent], solid: [theme.solid, theme.onSolid], light: ['#f5f7ff', '#121b4d'],
    quiet: ['transparent', theme.ink], danger: ['transparent', theme.danger],
  }[kind];
  return (
    <Tap {...props} style={[{minHeight: small || kind === 'quiet' || kind === 'danger' ? 48 : 56, borderRadius: 16, borderCurve: 'continuous', paddingHorizontal: 16, paddingVertical: 8, flexDirection: 'row', gap: 8, backgroundColor: background}, center, style]}>
      {icon && <Icon name={icon} color={ink} />}
      <Txt kind="name" color={ink} style={{textAlign: 'center', flexShrink: 1}}>{children}</Txt>
    </Tap>
  );
}

export function IconButton({icon, label, color, filled, ...props}: TapProps & {icon: IconName; label: string; color?: string; filled?: boolean}) {
  const theme = useTheme();
  return (
    <Tap label={label} {...props} style={[{width: 48, height: 48, borderRadius: 24, backgroundColor: filled ? theme.accent : undefined}, center, props.style]}>
      <Icon name={icon} color={filled ? theme.onAccent : color ?? theme.ink} />
    </Tap>
  );
}

/** A quiet text action beside a heading. */
export function Link({children, ...props}: TapProps) {
  const theme = useTheme();
  return <Tap {...props} style={[{minHeight: 48, minWidth: 48, paddingHorizontal: 8, borderRadius: 16}, center, props.style]}><Txt kind="strong" color={theme.action}>{children}</Txt></Tap>;
}

export function Glass({style, children, tone, ...props}: ViewProps & {tone?: string}) {
  const theme = useTheme();
  const blur = process.env.EXPO_OS !== 'android' && !theme.contrast;
  return (
    <View {...props} style={[{overflow: 'hidden', borderCurve: 'continuous', boxShadow: theme.float, borderWidth: theme.line || 1, borderColor: theme.hair, backgroundColor: blur ? undefined : theme.card}, style]}>
      {blur && <BlurView intensity={64} tint={theme.dark ? 'dark' : 'light'} style={{position: 'absolute', inset: 0}} />}
      {blur && <View style={{position: 'absolute', inset: 0, backgroundColor: tone ?? theme.glass}} />}
      {children}
    </View>
  );
}

export function Card({style, ...props}: ViewProps) {
  const theme = useTheme();
  return <View {...props} style={[{backgroundColor: theme.card, borderRadius: 24, borderCurve: 'continuous', padding: 8, boxShadow: theme.shadow, borderWidth: theme.line, borderColor: theme.hair}, style]} />;
}

export function Tile({icon, color}: {icon: IconName; color?: string}) {
  const theme = useTheme();
  return (
    <View style={[{width: 48, height: 48, borderRadius: 16, borderCurve: 'continuous', backgroundColor: theme.tint, borderWidth: theme.line && 1.5, borderColor: theme.hair}, center]}>
      <Icon name={icon} color={color ?? theme.action} />
    </View>
  );
}

export function Row({icon, title, meta, value, end = icon ? undefined : 'next', danger, lead, ...props}: TapProps & {
  icon?: IconName; title: string; meta?: string; value?: string; end?: IconName | 'none'; danger?: boolean; lead?: React.ReactNode;
}) {
  const theme = useTheme();
  const ink = danger ? theme.danger : theme.ink;
  return (
    <Tap label={[title, meta, value].filter(Boolean).join(', ')} {...props} style={[{minHeight: 64, padding: 8, borderRadius: 16, flexDirection: 'row', alignItems: 'center', gap: 16}, props.style]}>
      {lead ?? (icon && <Tile icon={icon} color={danger ? theme.danger : undefined} />)}
      <View style={{flex: 1}}>
        <Txt kind="name" color={ink} numberOfLines={2}>{title}</Txt>
        {!!meta && <Txt kind="meta">{meta}</Txt>}
      </View>
      {!!value && <Txt kind="meta">{value}</Txt>}
      {end && end !== 'none' && <Icon name={end} color={theme.muted} />}
    </Tap>
  );
}

export function SwitchRow({title, meta, on, onChange}: {title: string; meta?: string; on: boolean; onChange: (on: boolean) => void}) {
  const theme = useTheme();
  return (
    <Tap accessibilityRole="switch" accessibilityState={{checked: on}} aria-checked={on} label={title} accessibilityHint={meta} feel onPress={() => onChange(!on)}
      style={{minHeight: 64, padding: 8, borderRadius: 16, flexDirection: 'row', alignItems: 'center', gap: 16}}>
      <View style={{flex: 1}}>
        <Txt kind="name">{title}</Txt>
        {!!meta && <Txt kind="meta">{meta}</Txt>}
      </View>
      <View style={{width: 52, height: 32, borderRadius: 16, padding: 4, backgroundColor: on ? theme.action : theme.contrast ? '#8a8a8a' : theme.muted}}>
        <Animated.View style={{width: 24, height: 24, borderRadius: 12, backgroundColor: on && theme.dark ? '#10183a' : '#fdfdff', transform: [{translateX: on ? 20 : 0}], transitionProperty: 'transform', transitionDuration: 200, transitionTimingFunction: 'ease-out'}} />
      </View>
    </Tap>
  );
}

export function Segments<T extends string>({options, value, onChange, label}: {options: {id: T; name: string}[]; value: T; onChange: (id: T) => void; label: string}) {
  const theme = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{flexDirection: 'row', borderRadius: 16, borderCurve: 'continuous', padding: 4, backgroundColor: theme.segment, borderWidth: theme.line, borderColor: theme.hair}}>
      {options.map(({id, name}) => {
        const on = id === value;
        return (
          <Tap key={id} label={name} accessibilityRole="radio" accessibilityState={{checked: on}} aria-checked={on} onPress={() => { if (!on) { felt(); onChange(id); } }}
            style={[{flex: 1, minHeight: 44, borderRadius: 12, paddingHorizontal: 4, backgroundColor: on ? theme.raised : undefined, boxShadow: on && !theme.contrast ? '0 2px 8px #22347f1f' : undefined}, center]}>
            <Txt kind="label" color={on ? theme.contrast ? theme.onAccent : theme.ink : theme.muted} style={{textAlign: 'center'}}>{name}</Txt>
          </Tap>
        );
      })}
    </View>
  );
}

/** `secret` hides what is typed, with a way to look at it. */
export function Field({icon, style, label, tall, secret, ...props}: TextInputProps & {icon?: IconName; label: string; tall?: boolean; secret?: boolean}) {
  const theme = useTheme();
  const [seen, setSeen] = useState(false);
  return (
    <View style={[{flexDirection: 'row', alignItems: tall ? 'flex-start' : 'center', gap: 8, minHeight: 48, borderRadius: 16, borderCurve: 'continuous', paddingHorizontal: 16, backgroundColor: theme.card, boxShadow: theme.shadow, borderWidth: theme.line || 1, borderColor: theme.contrast ? theme.hair : theme.segment}, style]}>
      {icon && <Icon name={icon} color={theme.muted} />}
      <TextInput accessibilityLabel={label} aria-label={label} placeholderTextColor={theme.muted} selectionColor={theme.action} keyboardAppearance={theme.dark ? 'dark' : 'light'} multiline={tall}
        {...(secret ? {secureTextEntry: !seen, autoCapitalize: 'none', autoCorrect: false, autoComplete: 'off', textContentType: 'none', maxLength: 127} as const : null)} {...props}
        style={{flex: 1, minWidth: 0, minHeight: tall ? 96 : 48, paddingVertical: tall ? 12 : 0, color: theme.ink, fontFamily: 'Figtree_500Medium', fontSize: 16, textAlignVertical: tall ? 'top' : 'center', ...(process.env.EXPO_OS === 'web' ? {outlineStyle: 'none'} as any : null)}} />
      {secret && <Link label={seen ? 'Hide password' : 'Show password'} onPress={() => setSeen(!seen)} style={{marginRight: -8}}>{seen ? 'Hide' : 'Show'}</Link>}
    </View>
  );
}

/** Stands in for something that is loading, in the same size, so nothing jumps. */
export function Bone({width, height, radius = 8, color, style}: {width: number | `${number}%`; height: number; radius?: number; color?: string; style?: ViewProps['style']}) {
  const theme = useTheme();
  const still = useReducedMotion();
  const pulse = useSharedValue(1);
  useEffect(() => {
    if (!still) pulse.set(withRepeat(withTiming(0.5, {duration: 800, easing: Easing.inOut(Easing.ease)}), -1, true));
    return () => cancelAnimation(pulse);
  }, [pulse, still]);
  const animated = useAnimatedStyle(() => ({opacity: pulse.get()}));
  return <Animated.View style={[{width, height, borderRadius: radius, backgroundColor: color ?? theme.bone}, style, animated]} />;
}

/** Empty and problem screens: what happened, and the next thing to do. */
export function Notice({art, title, children, actions}: {art?: React.ReactNode; title: string; children: string; actions?: React.ReactNode}) {
  const theme = useTheme();
  return (
    <View style={{alignItems: 'center', padding: 24, gap: 8, width: '100%', maxWidth: 400, alignSelf: 'center'}}>
      {art && <View style={{marginBottom: 16}}>{art}</View>}
      <Txt kind="headline" style={{textAlign: 'center'}}>{title}</Txt>
      <Txt color={theme.muted} style={{textAlign: 'center'}}>{children}</Txt>
      {actions && <View style={{alignSelf: 'stretch', gap: 8, marginTop: 16}}>{actions}</View>}
    </View>
  );
}
