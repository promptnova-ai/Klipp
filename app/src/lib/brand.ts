/**
 * Klipp semantic design tokens following RootNative's theme categories:
 * colour, typography, spacing, shape, elevation, motion and state.
 * Klipp's Caribbean brand and role accents remain the source of truth.
 */
export const KlippColors = {
  navy: '#10213B', navyDeep: '#0B172A', slate: '#334155',
  blue: '#087EFA', blueDark: '#0668D5', teal: '#00C9B7', tealDark: '#00796B',
  coral: '#FF6B57', gold: '#D49700', goldLight: '#FFF5D9',
  canvas: '#F6F8FB', white: '#FFFFFF', muted: '#64748B', border: '#E7ECF2',
  input: '#F5F7FA', hint: '#8793A5', danger: '#B42318', success: '#16845B',
  warning: '#A86B00', ink: '#10213B', surface: '#FFFFFF', surfaceRaised: '#FFFFFF',
  surfaceMuted: '#F7F9FC', surfaceBlue: '#EAF4FF', surfaceTeal: '#E7FAF7',
  surfaceViolet: '#F1EDFA', surfaceAmber: '#FFF8E8', surfaceRose: '#FFF1F0',
  divider: '#E9EEF4', focus: 'rgba(8, 126, 250, 0.24)',
  overlay: 'rgba(11, 23, 42, 0.58)',
} as const;

export const RoleThemes = {
  client: { accent: KlippColors.blue, accentStrong: KlippColors.blueDark, accentSoft: KlippColors.surfaceBlue, canvas: KlippColors.canvas, ink: KlippColors.navy, label: 'CLIENTE' },
  pro: { accent: KlippColors.teal, accentStrong: KlippColors.tealDark, accentSoft: KlippColors.surfaceTeal, canvas: '#F4FAF9', ink: '#123C39', label: 'KLIPP PRO' },
  admin: { accent: '#7051C8', accentStrong: '#593DAA', accentSoft: KlippColors.surfaceViolet, canvas: '#F7F6FB', ink: '#27213F', label: 'ADMINISTRACIÓN' },
} as const;

export type KlippRole = keyof typeof RoleThemes;

export const KlippSpacing = {
  0: 0, 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 7: 28,
  8: 32, 10: 40, 12: 48, 16: 64,
} as const;

export const KlippTypography = {
  display: { fontSize: 34, lineHeight: 40, fontWeight: '900' as const, letterSpacing: -1.05 },
  headline: { fontSize: 28, lineHeight: 34, fontWeight: '850' as const, letterSpacing: -0.75 },
  titleLarge: { fontSize: 21, lineHeight: 27, fontWeight: '800' as const, letterSpacing: -0.35 },
  title: { fontSize: 17, lineHeight: 23, fontWeight: '800' as const },
  body: { fontSize: 14, lineHeight: 21, fontWeight: '400' as const },
  bodySmall: { fontSize: 12, lineHeight: 18, fontWeight: '400' as const },
  label: { fontSize: 12, lineHeight: 16, fontWeight: '700' as const },
  caption: { fontSize: 10, lineHeight: 14, fontWeight: '700' as const, letterSpacing: 0.3 },
} as const;

export const KlippShape = {
  card: 22, cardLarge: 28, panel: 20, control: 15, input: 14, chip: 999, sheetTop: 28, dialog: 24,
} as const;

export const KlippElevation = {
  card: { shadowOpacity: 0.045, shadowRadius: 18, shadowOffset: { width: 0, height: 6 }, elevation: 2 },
  raised: { shadowOpacity: 0.08, shadowRadius: 24, shadowOffset: { width: 0, height: 10 }, elevation: 4 },
  floating: { shadowOpacity: 0.14, shadowRadius: 28, shadowOffset: { width: 0, height: 12 }, elevation: 7 },
} as const;

export const KlippMotion = {
  fast: 120, standard: 200, screen: 260, slow: 340, pressScale: 0.985,
  screenOffset: 10, sheetDuration: 280, reduceMotionDuration: 0,
} as const;

export const KlippLayout = {
  pageGutter: 24, pageGutterCompact: 16, contentMaxWidth: 1120, contentNarrowWidth: 760,
  radiusCard: KlippShape.card, radiusCardLarge: KlippShape.cardLarge,
  radiusControl: KlippShape.control, radiusPill: KlippShape.chip,
  controlHeight: 52, sectionGap: 28, cardGap: 16,
  radiusInput: KlippShape.input, minTouchTarget: 48,
} as const;

export const KlippState = {
  pressedOpacity: 0.88, hoveredOpacity: 0.94, disabledOpacity: 0.48,
  selectedBorderWidth: 1.5, focusRingWidth: 3,
} as const;
