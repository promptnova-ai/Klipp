/** Klipp design system: brand identity + Door Hub's clean surface language. */
export const KlippColors = {
  navy: '#10213B',
  navyDeep: '#0B172A',
  slate: '#334155',
  blue: '#087EFA',
  blueDark: '#0668D5',
  teal: '#00C9B7',
  tealDark: '#008F83',
  coral: '#FF6B57',
  gold: '#D49700',
  goldLight: '#FFF5D9',
  canvas: '#F9F9F9',
  white: '#FFFFFF',
  muted: '#636A75',
  border: '#EFEFEF',
  input: '#F5F5F5',
  hint: '#D1D3D4',
  danger: '#B42318',
  success: '#16845B',
  warning: '#F4BF4B',
  ink: '#10213B',
  surfaceMuted: '#FCFCFC',
  surfaceBlue: '#EAF4FF',
  surfaceTeal: '#E7FAF7',
  surfaceViolet: '#F1EDFA',
  surfaceAmber: '#FFF8E8',
  surfaceRose: '#FFF1F0',
  overlay: 'rgba(15, 22, 33, 0.58)',
} as const;

export const RoleThemes = {
  client: {
    accent: KlippColors.blue,
    accentStrong: KlippColors.blueDark,
    accentSoft: KlippColors.surfaceBlue,
    canvas: KlippColors.canvas,
    ink: KlippColors.navy,
    label: 'CLIENTE',
  },
  pro: {
    accent: KlippColors.teal,
    accentStrong: KlippColors.tealDark,
    accentSoft: KlippColors.surfaceTeal,
    canvas: '#F5FAF9',
    ink: '#123C39',
    label: 'KLIPP PRO',
  },
  admin: {
    accent: '#7051C8',
    accentStrong: '#593DAA',
    accentSoft: KlippColors.surfaceViolet,
    canvas: '#F6F5FA',
    ink: '#27213F',
    label: 'ADMINISTRACIÓN',
  },
} as const;

export type KlippRole = keyof typeof RoleThemes;

export const KlippLayout = {
  pageGutter: 24,
  pageGutterCompact: 16,
  contentMaxWidth: 1120,
  contentNarrowWidth: 760,
  radiusCard: 20,
  radiusCardLarge: 24,
  radiusControl: 10,
  radiusPill: 999,
  controlHeight: 50,
  sectionGap: 24,
  cardGap: 14,
  radiusInput: 10,
  minTouchTarget: 48,
} as const;

export const KlippMotion = {
  fast: 140,
  standard: 220,
  screen: 280,
  slow: 360,
  pressScale: 0.985,
  screenOffset: 12,
  reduceMotionDuration: 0,
} as const;
