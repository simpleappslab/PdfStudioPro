import {useColorScheme} from 'react-native';

import {useSettings, type ThemeName} from './settings';

// 60% background, 30% surfaces, 10% accent. The accent is only for the main action and active items.
const everyday = {
  name: 'everyday' as ThemeName, dark: false, contrast: false,
  background: '#e9eef8', glow: '#35c9f52b', card: '#fafbff', ink: '#10183a', muted: '#4a557a', action: '#22347f', tint: '#e6ebf8',
  accent: '#35c9f5', onAccent: '#10183a', solid: '#1b2a6b', onSolid: '#f5f7ff', segment: '#d9e1f2', raised: '#fafbff',
  hero: ['#2b409a', '#121b4d'] as [string, string], heroInk: '#f5f7ff', heroMuted: '#c9d4f7',
  danger: '#b81e54', glass: '#fafbffc4', hair: '#ffffffb3', line: 0, bone: '#d5ddef',
  shadow: '0 1px 2px #22347f0a, 0 8px 32px #22347f14', float: '0 8px 40px #22347f2e', scrim: '#0a10248a',
};
export type Theme = typeof everyday;
const dark: Theme = {
  ...everyday, name: 'dark', dark: true,
  background: '#0b1024', glow: '#3d5be02e', card: '#161e3c', ink: '#eef2ff', muted: '#aab6da', action: '#8fdcf7', tint: '#222c52', segment: '#222c52', raised: '#3b4877',
  solid: '#e8edff', onSolid: '#10183a', hero: ['#24378c', '#0f1739'], danger: '#ff8fb1', glass: '#1c2648c7', hair: '#aab6da2e', bone: '#26305a',
  shadow: '0 8px 32px #02051433', float: '0 8px 40px #02051480',
};
const contrast: Theme = {
  ...everyday, name: 'contrast', dark: true, contrast: true,
  background: '#000000', glow: '#00000000', card: '#000000', ink: '#ffffff', muted: '#ececec', action: '#ffe600', tint: '#000000', segment: '#000000', raised: '#ffe600',
  accent: '#ffe600', onAccent: '#000000', solid: '#ffffff', onSolid: '#000000', hero: ['#000000', '#000000'], heroInk: '#ffffff', heroMuted: '#ffffff',
  danger: '#ffa3b4', glass: '#000000', hair: '#ffffff', line: 2, bone: '#5c5c5c', shadow: '0 0 0 0 #00000000', float: '0 0 0 0 #00000000', scrim: '#000000cc',
};
export const themes = {everyday, dark, contrast};

export function useTheme(): Theme {
  const {theme, matchPhone} = useSettings();
  const phone = useColorScheme();
  return themes[matchPhone && phone === 'dark' && theme === 'everyday' ? 'dark' : theme];
}
