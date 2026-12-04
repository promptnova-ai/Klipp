import { darkTheme, lightTheme, type Theme } from '@rootnative/core';

import { KlippColors, RoleThemes, type KlippRole } from '@/lib/brand';

type ThemeMode = 'light' | 'dark';

function createKlippTheme(role: KlippRole, mode: ThemeMode): Theme {
  const roleTheme = RoleThemes[role];
  const dark = mode === 'dark';
  const accentSurface = dark ? KlippColors.darkSurfaceSelected : roleTheme.accentSoft;
  const surface = dark ? KlippColors.darkSurface : KlippColors.white;
  const canvas = dark ? KlippColors.darkCanvas : KlippColors.ivory;
  const ink = dark ? KlippColors.darkInk : KlippColors.ink;
  const muted = dark ? KlippColors.darkMuted : KlippColors.muted;
  const outline = dark ? '#59617B' : '#B8BAC5';
  const outlineVariant = dark ? '#3E4663' : KlippColors.border;
  const base = dark ? darkTheme : lightTheme;

  return {
    ...base,
    colors: {
      ...base.colors,
      primary: roleTheme.accent,
      onPrimary: roleTheme.onAccent,
      primaryContainer: accentSurface,
      onPrimaryContainer: dark ? KlippColors.darkInk : roleTheme.accentStrong,
      primaryFixed: roleTheme.accentSoft,
      onPrimaryFixed: KlippColors.ink,
      primaryFixedDim: roleTheme.accent,
      onPrimaryFixedVariant: roleTheme.accentStrong,
      secondary: KlippColors.coral,
      onSecondary: KlippColors.white,
      secondaryContainer: dark ? '#4C332F' : KlippColors.surfaceCoral,
      onSecondaryContainer: dark ? '#FFE0D9' : KlippColors.coralDark,
      secondaryFixed: KlippColors.surfaceCoral,
      onSecondaryFixed: KlippColors.ink,
      secondaryFixedDim: KlippColors.coral,
      onSecondaryFixedVariant: KlippColors.coralDark,
      tertiary: KlippColors.mint,
      onTertiary: KlippColors.ink,
      tertiaryContainer: dark ? '#25483D' : KlippColors.surfaceMint,
      onTertiaryContainer: dark ? '#D8F7EA' : '#24634D',
      tertiaryFixed: KlippColors.surfaceMint,
      onTertiaryFixed: KlippColors.ink,
      tertiaryFixedDim: KlippColors.mint,
      onTertiaryFixedVariant: '#24634D',
      error: dark ? '#FFB4AB' : KlippColors.danger,
      onError: dark ? '#690005' : KlippColors.white,
      errorContainer: dark ? '#93000A' : KlippColors.surfaceDanger,
      onErrorContainer: dark ? '#FFDAD6' : KlippColors.danger,
      background: canvas,
      onBackground: ink,
      surface,
      surfaceDim: dark ? '#0D1120' : '#EEECE6',
      surfaceBright: dark ? '#3B435D' : KlippColors.white,
      surfaceContainerLowest: dark ? '#0B0F1B' : KlippColors.white,
      surfaceContainerLow: dark ? '#171D30' : KlippColors.ivory,
      surfaceContainer: dark ? KlippColors.darkSurface : KlippColors.white,
      surfaceContainerHigh: dark ? '#2A3047' : KlippColors.surfaceMuted,
      surfaceContainerHighest: dark ? '#343B55' : '#E8E5DE',
      onSurface: ink,
      surfaceVariant: dark ? KlippColors.darkSurfaceSelected : KlippColors.surfaceMuted,
      onSurfaceVariant: muted,
      outline,
      outlineVariant,
      surfaceTint: roleTheme.accent,
      shadow: '#000000',
      scrim: dark ? 'rgba(0,0,0,0.64)' : 'rgba(23,27,45,0.58)',
      inverseSurface: dark ? KlippColors.ivory : KlippColors.ink,
      inverseOnSurface: dark ? KlippColors.ink : KlippColors.ivory,
      inversePrimary: dark ? roleTheme.accentSoft : roleTheme.accentStrong,
    },
    typography: {
      ...base.typography,
      displayLarge: { ...base.typography.displayLarge, fontWeight: '800', letterSpacing: -1.2 },
      headlineLarge: { ...base.typography.headlineLarge, fontWeight: '800', letterSpacing: -0.8 },
      headlineMedium: { ...base.typography.headlineMedium, fontWeight: '800', letterSpacing: -0.6 },
      titleLarge: { ...base.typography.titleLarge, fontWeight: '800', letterSpacing: -0.4 },
      titleMedium: { ...base.typography.titleMedium, fontWeight: '700' },
      labelLarge: { ...base.typography.labelLarge, fontWeight: '700' },
    },
    shape: {
      ...base.shape,
      roundness: 0.94,
      cornerExtraSmall: 5,
      cornerSmall: 10,
      cornerMedium: 14,
      cornerLarge: 22,
      cornerExtraLarge: 28,
      cornerFull: 999,
    },
    spacing: { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 },
    stateLayer: { ...base.stateLayer, pressedOpacity: 0.12, hoveredOpacity: 0.08, focusedOpacity: 0.12 },
  };
}

export const KlippClientTheme = createKlippTheme('client', 'light');
export const KlippProTheme = createKlippTheme('pro', 'light');
export const KlippAdminTheme = createKlippTheme('admin', 'light');
export const KlippDarkClientTheme = createKlippTheme('client', 'dark');
export const KlippDarkProTheme = createKlippTheme('pro', 'dark');
export const KlippDarkAdminTheme = createKlippTheme('admin', 'dark');
