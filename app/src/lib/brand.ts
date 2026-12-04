/**
 * Klipp Caribbean Utility design system.
 * RootNative UI supplies the animated component system and motion primitives;
 * Klipp's Caribbean Utility tokens provide the visual identity and role accents.
 * Role accents follow the approved Caribbean Utility reference:
 * cobalt for Client/Admin and coral for Klipp PRO.
 */
export const KlippColors = {
  // Canonical Caribbean palette — single source of truth for web and native.
  cobalt: '#3D5AFE',
  cobaltDark: '#3048D8',
  coral: '#FF7058',
  coralDark: '#C13A27',
  mint: '#BCEBD8',
  ivory: '#F7F5F0',
  ink: '#171B2D',
  white: '#FFFFFF',
  muted: '#666B7C',
  border: '#E8E5DE',
  surface: '#FFFFFF',
  surfaceRaised: '#FFFFFF',
  surfaceMuted: '#F1EFE9',
  surfaceBlue: '#E9EDFF',
  surfaceCoral: '#FFF0EC',
  surfaceMint: '#E7F7F0',
  surfaceSuccess: '#E8F7EE',
  surfaceWarning: '#FFF4DB',
  surfaceDanger: '#FEECEB',
  danger: '#B93624',
  success: '#247A5A',
  warning: '#A85A25',
  slate: '#3D4358',
  darkCanvas: '#111525',
  darkSurface: '#22283D',
  darkSurfaceSelected: '#303B68',
  darkInk: '#F7F5F0',
  darkMuted: '#B7BDCE',

  // Compatibility aliases: keep existing screens on the canonical palette
  navy: '#171B2D',
  navyDeep: '#111525',
  blue: '#3D5AFE',
  blueDark: '#3048D8',
  teal: '#FF7058',
  tealDark: '#C13A27',
  gold: '#FF7058',
  goldLight: '#FFF4DB',
  canvas: '#F7F5F0',
  input: '#F1EFE9',
  hint: '#666B7C',
  surfaceTeal: '#E8F7EE',
  surfaceViolet: '#E9EDFF',
  surfaceAmber: '#FFF4DB',
  surfaceRose: '#FEECEB',
  divider: '#E8E5DE',
  focus: 'rgba(61, 90, 254, 0.24)',
  overlay: 'rgba(23, 27, 45, 0.58)',
  overlaySubtle: 'rgba(255, 255, 255, 0.09)',
} as const;

export const RoleThemes = {
  // The page template is shared. Only the semantic role accent changes.
  client: {
    accent: KlippColors.cobalt,
    onAccent: KlippColors.white,
    accentStrong: KlippColors.cobaltDark,
    accentSoft: KlippColors.surfaceBlue,
    canvas: KlippColors.ivory,
    ink: KlippColors.ink,
    label: 'CLIENTE',
  },
  pro: {
    accent: KlippColors.coral,
    onAccent: KlippColors.ink,
    accentStrong: KlippColors.coralDark,
    accentSoft: KlippColors.surfaceCoral,
    canvas: KlippColors.ivory,
    ink: KlippColors.ink,
    label: 'KLIPP PRO',
  },
  admin: {
    accent: KlippColors.cobalt,
    onAccent: KlippColors.white,
    accentStrong: KlippColors.cobaltDark,
    accentSoft: KlippColors.surfaceBlue,
    canvas: KlippColors.ivory,
    ink: KlippColors.ink,
    label: 'ADMINISTRACIÓN',
  },
} as const;

export type KlippRole = keyof typeof RoleThemes;

export const KlippSpacing = {
  0: 0, 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 7: 28,
  8: 32, 10: 40, 12: 48, 16: 64,
} as const;

export const KlippTypography = {
  display: { fontSize: 36, lineHeight: 42, fontWeight: '800' as const, letterSpacing: -0.8 },
  headline: { fontSize: 30, lineHeight: 36, fontWeight: '800' as const, letterSpacing: -0.7 },
  titleLarge: { fontSize: 22, lineHeight: 29, fontWeight: '800' as const, letterSpacing: -0.45 },
  title: { fontSize: 19, lineHeight: 25, fontWeight: '800' as const },
  body: { fontSize: 15, lineHeight: 22, fontWeight: '400' as const },
  bodySmall: { fontSize: 13, lineHeight: 19, fontWeight: '400' as const },
  label: { fontSize: 13, lineHeight: 18, fontWeight: '700' as const },
  caption: { fontSize: 11, lineHeight: 15, fontWeight: '700' as const, letterSpacing: 0.2 },
} as const;

export const KlippShape = {
  small: 8, medium: 12, card: 22, cardLarge: 28, panel: 20,
  control: 16, input: 16, chip: 999, sheetTop: 28, dialog: 24,
} as const;

export const KlippElevation = {
  card: { shadowColor: '#171B2D', shadowOpacity: 0.035, shadowRadius: 20, shadowOffset: { width: 0, height: 7 }, elevation: 2 },
  raised: { shadowColor: '#171B2D', shadowOpacity: 0.08, shadowRadius: 24, shadowOffset: { width: 0, height: 10 }, elevation: 4 },
  floating: { shadowColor: '#171B2D', shadowOpacity: 0.10, shadowRadius: 24, shadowOffset: { width: 0, height: 8 }, elevation: 5 },
} as const;

export const KlippMotion = {
  fast: 140, standard: 220, screen: 280, slow: 360,
  pressScale: 0.985, screenOffset: 12, sheetDuration: 280, reduceMotionDuration: 0,
} as const;

export const KlippState = {
  pressedOpacity: 0.88, hoveredOpacity: 0.94, disabledOpacity: 0.48,
  selectedBorderWidth: 1.5, focusRingWidth: 3,
} as const;

export const KlippLayout = {
  pageGutter: 24, pageGutterCompact: 16, contentMaxWidth: 1120, contentNarrowWidth: 760,
  radiusCard: KlippShape.card, radiusCardLarge: KlippShape.cardLarge,
  radiusControl: KlippShape.control, radiusPill: KlippShape.chip,
  controlHeight: 54, sectionGap: 28, cardGap: 16,
  radiusInput: KlippShape.input, minTouchTarget: 48, minTapTarget: 48,
} as const;
