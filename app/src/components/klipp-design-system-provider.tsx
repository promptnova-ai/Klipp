import type { PropsWithChildren } from 'react';
import { ThemeProvider, defineTheme, lightTheme } from '@rootnative/core';
import { PortalHost } from '@rootnative/components/portal';

import {
  KlippColors,
  KlippElevation,
  KlippShape,
  KlippSpacing,
  KlippTypography,
} from '@/lib/brand';

// RootNative owns component state layers, spring physics, focus treatment and
// the portal stack. Klipp supplies the actual visual language and role accents.
const klippRootNativeTheme = defineTheme({
  ...lightTheme,
  colors: {
    ...lightTheme.colors,
    primary: KlippColors.cobalt,
    onPrimary: KlippColors.white,
    primaryContainer: KlippColors.surfaceBlue,
    onPrimaryContainer: KlippColors.cobaltDark,
    secondary: KlippColors.coral,
    onSecondary: KlippColors.white,
    secondaryContainer: KlippColors.surfaceCoral,
    onSecondaryContainer: KlippColors.coralDark,
    tertiary: KlippColors.mint,
    onTertiary: KlippColors.ink,
    tertiaryContainer: KlippColors.surfaceMint,
    onTertiaryContainer: KlippColors.ink,
    error: KlippColors.danger,
    onError: KlippColors.white,
    errorContainer: KlippColors.surfaceDanger,
    onErrorContainer: KlippColors.danger,
    background: KlippColors.ivory,
    onBackground: KlippColors.ink,
    surface: KlippColors.white,
    surfaceDim: KlippColors.border,
    surfaceBright: KlippColors.white,
    surfaceContainerLowest: KlippColors.white,
    surfaceContainerLow: KlippColors.ivory,
    surfaceContainer: KlippColors.surfaceMuted,
    surfaceContainerHigh: '#EAE7E0',
    surfaceContainerHighest: '#E2DED5',
    onSurface: KlippColors.ink,
    surfaceVariant: KlippColors.surfaceMuted,
    onSurfaceVariant: KlippColors.slate,
    outline: KlippColors.muted,
    outlineVariant: KlippColors.border,
    surfaceTint: KlippColors.cobalt,
    shadow: KlippColors.ink,
    scrim: KlippColors.overlay,
    inverseSurface: KlippColors.ink,
    inverseOnSurface: KlippColors.white,
    inversePrimary: KlippColors.mint,
  },
  typography: {
    ...lightTheme.typography,
    displayLarge: { ...lightTheme.typography.displayLarge, ...KlippTypography.display },
    headlineLarge: { ...lightTheme.typography.headlineLarge, ...KlippTypography.headline },
    titleLarge: { ...lightTheme.typography.titleLarge, ...KlippTypography.titleLarge },
    bodyMedium: { ...lightTheme.typography.bodyMedium, ...KlippTypography.body },
    labelLarge: { ...lightTheme.typography.labelLarge, ...KlippTypography.label },
  },
  shape: {
    ...lightTheme.shape,
    roundness: 1,
    cornerNone: 0,
    cornerExtraSmall: 4,
    cornerSmall: KlippShape.small,
    cornerMedium: KlippShape.medium,
    cornerLarge: KlippShape.panel,
    cornerExtraLarge: KlippShape.cardLarge,
    cornerFull: KlippShape.chip,
  },
  spacing: {
    ...lightTheme.spacing,
    xs: KlippSpacing[1],
    sm: KlippSpacing[2],
    md: KlippSpacing[4],
    lg: KlippSpacing[6],
    xl: KlippSpacing[8],
  },
  elevation: {
    ...lightTheme.elevation,
    level1: { ...lightTheme.elevation.level1, ...KlippElevation.card },
    level2: { ...lightTheme.elevation.level2, ...KlippElevation.raised },
    level3: { ...lightTheme.elevation.level3, ...KlippElevation.floating },
    level4: { ...lightTheme.elevation.level4, ...KlippElevation.floating },
    level5: { ...lightTheme.elevation.level5, ...KlippElevation.floating },
  },
  brand: {
    clientAccent: KlippColors.cobalt,
    proAccent: KlippColors.coral,
    adminAccent: KlippColors.cobalt,
    canvas: KlippColors.ivory,
  },
});

export function KlippDesignSystemProvider({ children }: PropsWithChildren) {
  return (
    <ThemeProvider theme={klippRootNativeTheme}>
      <PortalHost style={{ flex: 1 }}>
        {children}
      </PortalHost>
    </ThemeProvider>
  );
}
