// One indigo family from the app icon. Approved design: Subframe project "PDF Studio Pro", glass version.
export const colors = {
  night: '#17123f',
  glow: '#6a5cf0',
  glowSoft: '#3f34a8',
  brand: '#4338ca',
  brandDeep: '#2a2378',
  tint: '#eeedfb',
  white: '#ffffff',
  onGlassMuted: '#e4e1ff',
  onGlassQuiet: '#d3d0f7',
  ink: '#14161f',
  muted: '#565b6b',
  line: '#d5d9e2',
  danger: '#ffb4ab',
} as const;

// Glass is tinted dark so white text stays readable over a white page.
export const glass = {
  fill: 'rgba(27,21,80,0.82)',
  solid: '#35306b',
  edge: 'rgba(255,255,255,0.30)',
  control: 'rgba(255,255,255,0.14)',
  blur: 16,
} as const;

// 8-point grid, with 4 for small gaps.
export const space = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 } as const;
export const radius = { page: 8, control: 16, panel: 24 } as const;
export const target = 48;

export const font = {
  regular: 'SchibstedGrotesk_400Regular',
  medium: 'SchibstedGrotesk_500Medium',
  bold: 'SchibstedGrotesk_700Bold',
} as const;

export const motion = { quick: 180, hideAfter: 3000 } as const;
