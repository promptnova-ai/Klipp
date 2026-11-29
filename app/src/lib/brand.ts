/** Klipp design system: official brand palette + consistent premium app surfaces. */
export const KlippColors = {
  navy: '#10213B',
  navyDeep: '#0B172A',
  slate: '#334155',
  blue: '#087EFA',
  blueDark: '#0668D5',
  teal: '#00C9B7',
  tealDark: '#00796B',
  coral: '#FF6B57',
  gold: '#D49700',
  goldLight: '#FFF5D9',
  canvas: '#F7F9FC',
  white: '#FFFFFF',
  muted: '#64748B',
  border: '#E8EDF3',
  input: '#F3F6FA',
  hint: '#8793A5',
  danger: '#B42318',
  success: '#16845B',
  warning: '#A86B00',
  ink: '#10213B',
  surfaceMuted: '#F8FAFC',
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
  radiusControl: 14,
  radiusPill: 999,
  controlHeight: 52,
  sectionGap: 28,
  cardGap: 16,
  radiusInput: 12,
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
