import Svg, { Path } from 'react-native-svg';

// The web app's own line icons (ui/icons.mjs), so both apps match.
const paths = {
  home: 'M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1Z',
  open: 'M3 6h7l2 3h9v11H3Z',
  scan: 'M4 8V4h4m8 0h4v4m0 8v4h-4M8 20H4v-4M4 12h16',
  sign: 'M3 17c3-6 5 2 8-3s4 4 7 0M3 21h18',
  edit: 'M4 20h4L19 9l-4-4L4 16Z',
  merge: 'M7 4v6a4 4 0 0 0 4 4h6M17 20v-6M14 11l3 3 3-3',
  tools: 'M5 5h5v5H5ZM14 5h5v5h-5ZM5 14h5v5H5ZM16.5 14v5M14 16.5h5',
  text: 'M5 7V5h14v2M12 5v14M9 19h6',
  highlight: 'm9 15-3-3 9-9 4 4-9 9ZM6 12l-2 5h5l1-1M4 21h16',
  pages: 'M8 3h11v14H8ZM5 7v14h11',
  image: 'M4 5h16v14H4ZM4 16l5-5 4 4 3-3 4 4M15 9h.01',
  back: 'm15 5-7 7 7 7',
  undo: 'M8 5 4 9l4 4M4 9h10a5 5 0 0 1 0 10h-3',
  close: 'M6 6l12 12M18 6 6 18',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14',
  minus: 'M5 12h14',
  plus: 'M5 12h14M12 5v14',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  share: 'M12 15V3M8 7l4-4 4 4M7 11H5v10h14V11h-2',
} as const;

export type IconName = keyof typeof paths;

type Props = { name: IconName; size?: number; color: string; weight?: number; filled?: boolean };

export function Icon({ name, size = 24, color, weight = 1.8, filled }: Props) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d={paths[name]} fill={filled ? color : 'none'} stroke={color} strokeWidth={name === 'more' ? 2.6 : weight} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}
