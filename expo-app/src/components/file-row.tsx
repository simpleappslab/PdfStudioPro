import {router} from 'expo-router';
import {View} from 'react-native';
import Animated, {FadeInUp} from 'react-native-reanimated';

import {relativeTime} from '@core/home-core.mjs';

import type {Doc} from '@/lib/library';
import {useReading} from '@/lib/reading';
import {useTheme} from '@/lib/theme';

import {Icon, type IconName} from './icon';
import {openSheet} from './overlay';
import {PagePicture} from './page-picture';
import {FileSheet} from './sheets';
import {Tap} from './tap';
import {Txt} from './text';

export const pagesText = (pages: number) => `${pages} ${pages === 1 ? 'page' : 'pages'}`;

/** "Just now" and "Yesterday" after a comma. A month keeps its capital. */
const midSentence = (time: string) => time.replace(/^(Just|Yesterday)/, word => word.toLowerCase());

/** One PDF. Tapping it opens its actions in place. */
export function FileRow({doc, open, onToggle}: {doc: Doc; open: boolean; onToggle: () => void}) {
  const theme = useTheme();
  const reading = useReading(doc.id);
  const actions: [IconName, string, () => void][] = [
    ['files', 'Open', () => router.push(`/doc/${doc.id}`)],
    ['highlight', 'Mark up', () => router.push(`/doc/${doc.id}?tool=highlight`)],
    ['sign', 'Sign', () => router.push(`/doc/${doc.id}/sign`)],
    ['pages', 'Arrange', () => router.push(`/doc/${doc.id}/arrange`)],
    ['more', 'More', () => openSheet(<FileSheet id={doc.id} />)],
  ];
  return (
    <View style={{borderRadius: 16, backgroundColor: open ? theme.tint : undefined, borderWidth: theme.line && 1.5, borderColor: open ? theme.accent : 'transparent'}}>
      <Tap label={doc.name} accessibilityHint="Shows what you can do with this file" accessibilityState={{expanded: open}} aria-expanded={open} feel onPress={onToggle}
        style={{minHeight: 80, padding: 8, flexDirection: 'row', alignItems: 'center', gap: 16}}>
        <PagePicture doc={doc} width={48} height={64} />
        <View style={{flex: 1}}>
          <Txt kind="name" numberOfLines={1}>{doc.name}</Txt>
          <Txt kind="meta">{reading ? `Reading page ${Math.min(reading.done + 1, reading.total)} of ${reading.total}` : `${pagesText(doc.pages)}, ${midSentence(relativeTime(doc.at, Date.now()))}`}</Txt>
        </View>
        <View style={{transform: [{rotate: open ? '180deg' : '0deg'}]}}><Icon name="down" color={theme.muted} /></View>
      </Tap>
      {open && (
        <Animated.View entering={FadeInUp.duration(200)} style={{flexDirection: 'row', paddingBottom: 8}}>
          {actions.map(([icon, name, run]) => (
            <Tap key={name} label={`${name}, ${doc.name}`} onPress={run} style={{flex: 1, alignItems: 'center', gap: 4}}>
              <View style={{width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.card, borderWidth: theme.line && 1.5, borderColor: theme.hair}}>
                <Icon name={icon} color={theme.action} />
              </View>
              <Txt kind="label" numberOfLines={1}>{name}</Txt>
            </Tap>
          ))}
        </Animated.View>
      )}
    </View>
  );
}
