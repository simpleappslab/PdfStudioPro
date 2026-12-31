// Mirrors the web app's tokens in ui/workspace.css so both apps share one palette.
export const colors = {
  brand: '#4f46d6',
  brandStrong: '#4035ba',
  onBrand: '#ffffff',
  bg: '#ffffff',
  surface: '#f8f9fd',
  surface2: '#edf0f8',
  border: '#dce0ed',
  text: '#151a35',
  muted: '#565e78',
  error: '#a32944',
  success: '#087054',
} as const;

// 8-point grid: every spacing value is a multiple of 4, most are multiples of 8.
export const space = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 } as const;

export const radius = { control: 12, card: 24 } as const;

// Minimum touch target from the UX checklist (44 pt iOS, 48 dp Android).
export const touchTarget = 48;

export const type = {
  title: { fontSize: 26, fontWeight: '800' as const, color: colors.text },
  body: { fontSize: 16, lineHeight: 24, color: colors.text },
  label: { fontSize: 14, lineHeight: 20, color: colors.muted },
  button: { fontSize: 16, fontWeight: '700' as const },
} as const;
