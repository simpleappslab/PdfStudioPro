import {router} from 'expo-router';
import {TabList, Tabs, TabSlot, TabTrigger} from 'expo-router/ui';
import {View, type PressableProps} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';

import {Icon, type IconName} from '@/components/icon';
import {openSheet} from '@/components/overlay';
import {AddSheet} from '@/components/sheets';
import {Tap} from '@/components/tap';
import {Txt} from '@/components/text';
import {Glass} from '@/components/ui';
import {useTheme} from '@/lib/theme';

function Item({icon, name, isFocused, onPress}: PressableProps & {icon: IconName; name: string; isFocused?: boolean}) {
  const theme = useTheme();
  const color = isFocused ? theme.action : theme.muted;
  return (
    <Tap label={name} accessibilityRole={isFocused === undefined ? 'button' : 'tab'} accessibilityState={{selected: isFocused}} aria-selected={isFocused} feel onPress={onPress}
      style={{flex: 1, height: 72, alignItems: 'center', justifyContent: 'center', gap: 4, borderRadius: 24}}>
      <Icon name={icon} color={color} weight={isFocused ? 2.4 : 1.9} />
      <Txt kind="tab" color={color}>{name}</Txt>
    </Tap>
  );
}

export default function TabsLayout() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const bottom = Math.max(insets.bottom - 8, 16);
  return (
    <Tabs style={{flex: 1}}>
      <TabSlot style={{flex: 1}} />
      <View pointerEvents="box-none" style={{position: 'absolute', left: 16, right: 16, bottom, maxWidth: 480, marginHorizontal: 'auto'}}>
        <Glass style={{position: 'absolute', inset: 0, borderRadius: 32}} />
        <View style={{flexDirection: 'row', paddingHorizontal: 4}} accessibilityRole="tablist">
          <TabTrigger name="index" asChild><Item icon="files" name="Files" /></TabTrigger>
          <Item icon="plus" name="Open" onPress={() => openSheet(<AddSheet />)} />
          <Tap label="Scan" feel onPress={() => router.push('/scan')} style={{flex: 1, height: 96, marginTop: -24, alignItems: 'center', gap: 4}}>
            <View style={{width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.accent, boxShadow: theme.contrast ? '0 0 0 4px #000000' : '0 8px 24px #35c9f573'}}>
              <Icon name="scan" color={theme.onAccent} size={32} />
            </View>
            <Txt kind="tab">Scan</Txt>
          </Tap>
          <TabTrigger name="tools" asChild><Item icon="tools" name="Tools" /></TabTrigger>
          <TabTrigger name="settings" asChild><Item icon="settings" name="Settings" /></TabTrigger>
        </View>
      </View>
      <TabList style={{display: 'none'}}>
        <TabTrigger name="index" href="/" />
        <TabTrigger name="tools" href="/tools" />
        <TabTrigger name="settings" href="/settings" />
      </TabList>
    </Tabs>
  );
}
