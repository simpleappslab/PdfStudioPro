import { ReactNode } from 'react';
import { Pressable, StyleProp, StyleSheet, Text, TextStyle, View, ViewStyle } from 'react-native';
import { colors, font, glass, radius, space, target } from '../theme/tokens';
import { Glass } from './Glass';
import { Icon, IconName } from './Icon';

type LabelProps = { children: ReactNode; size?: number; weight?: keyof typeof font; color?: string; lines?: number; style?: StyleProp<TextStyle>; heading?: boolean };

export function Label({ children, size = 16, weight = 'regular', color = colors.ink, lines, style, heading }: LabelProps) {
  const lineHeight = Math.ceil((size * (size > 28 ? 1.05 : 1.35)) / 4) * 4;
  return (
    <Text role={heading ? 'heading' : undefined} numberOfLines={lines} style={[{ fontSize: size, lineHeight, fontFamily: font[weight], color }, style]}>
      {children}
    </Text>
  );
}

type PrimaryProps = { label: string; onPress: () => void; disabled?: boolean; tall?: boolean; style?: StyleProp<ViewStyle> };

export function Primary({ label, onPress, disabled, tall, style }: PrimaryProps) {
  return (
    <Pressable role="button" aria-disabled={disabled} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [styles.primary, tall && { height: 56 }, pressed && styles.primaryPressed, disabled && { opacity: 0.6 }, style]}>
      <Label weight="bold" color={colors.brandDeep}>{label}</Label>
    </Pressable>
  );
}

type IconButtonProps = { icon: IconName; label: string; onPress: () => void; disabled?: boolean; plain?: boolean; color?: string };

export function IconButton({ icon, label, onPress, disabled, plain, color = colors.white }: IconButtonProps) {
  return (
    <Pressable role="button" aria-label={label} aria-disabled={disabled} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [styles.icon, !plain && { backgroundColor: glass.control }, pressed && { backgroundColor: 'rgba(255,255,255,0.28)' }, disabled && { opacity: 0.4 }]}>
      <Icon name={icon} color={color} />
    </Pressable>
  );
}

type TabProps = { icon: IconName; label: string; active?: boolean; onPress: () => void };

export function DockItem({ icon, label, active, onPress }: TabProps) {
  const color = active ? colors.white : colors.onGlassQuiet;
  return (
    <Pressable role="button" aria-pressed={!!active} aria-label={label} onPress={onPress} style={({ pressed }) => [styles.dock, pressed && { opacity: 0.6 }]}>
      <Icon name={icon} color={color} weight={active ? 2.4 : 1.8} filled={active && icon === 'home'} />
      <Label size={12} weight={active ? 'bold' : 'medium'} color={color} lines={1}>{label}</Label>
    </Pressable>
  );
}

// Glass panel from the bottom, used for signing, pages, tools and file choices.
export function Sheet({ title, onClose, bottom, children }: { title: string; onClose: () => void; bottom: number; children: ReactNode }) {
  return (
    <View style={StyleSheet.absoluteFill} aria-modal role="dialog" aria-label={title}>
      <Pressable aria-label={`Close ${title}`} style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(11,8,48,0.35)' }]} onPress={onClose} />
      <Glass style={[styles.sheet, { bottom }]}>
        <View style={styles.sheetHead}>
          <Label size={24} weight="bold" color={colors.white} heading>{title}</Label>
          <IconButton icon="close" label="Close" onPress={onClose} />
        </View>
        {children}
      </Glass>
    </View>
  );
}

const styles = StyleSheet.create({
  primary: { height: target, borderRadius: radius.control, backgroundColor: colors.white, paddingHorizontal: space.lg, alignItems: 'center', justifyContent: 'center' },
  primaryPressed: { backgroundColor: colors.onGlassMuted },
  icon: { width: target, height: target, borderRadius: radius.control, alignItems: 'center', justifyContent: 'center' },
  dock: { flex: 1, height: 56, alignItems: 'center', justifyContent: 'center', gap: 2 },
  sheet: { position: 'absolute', left: space.md, right: space.md, maxHeight: '80%', padding: space.md, gap: space.md },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: space.sm },
});
