import { KlippColors, KlippLayout, RoleThemes } from "../src/lib/brand.ts";

function luminance(hex: string) {
  const channels = [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16) / 255);
  const linear = channels.map((channel) =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  );
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrastRatio(foreground: string, background: string) {
  const first = luminance(foreground);
  const second = luminance(background);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

function assertAccessiblePair(foreground: string, background: string, label: string) {
  const ratio = contrastRatio(foreground, background);
  if (ratio < 4.5) {
    throw new Error(`${label} contrast ${ratio.toFixed(2)}:1 is below WCAG AA 4.5:1`);
  }
}

Deno.test("role primary actions have accessible foreground contrast", () => {
  assertAccessiblePair(RoleThemes.client.onAccent, RoleThemes.client.accent, "Client primary action");
  assertAccessiblePair(RoleThemes.pro.onAccent, RoleThemes.pro.accent, "PRO primary action");
  assertAccessiblePair(RoleThemes.admin.onAccent, RoleThemes.admin.accent, "Admin primary action");
});

Deno.test("semantic status text meets WCAG AA on its tinted surface", () => {
  assertAccessiblePair(KlippColors.blueDark, KlippColors.surfaceBlue, "Info status");
  assertAccessiblePair(RoleThemes.pro.accentStrong, RoleThemes.pro.accentSoft, "PRO status");
  assertAccessiblePair(KlippColors.tealDark, KlippColors.surfaceCoral, "Legacy PRO status alias");
  assertAccessiblePair(KlippColors.success, KlippColors.surfaceSuccess, "Success status");
  assertAccessiblePair(KlippColors.warning, KlippColors.surfaceWarning, "Warning status");
  assertAccessiblePair(KlippColors.danger, KlippColors.surfaceDanger, "Danger status");
});

Deno.test("muted text remains readable on the primary canvas", () => {
  assertAccessiblePair(KlippColors.muted, KlippColors.ivory, "Muted text");
});

Deno.test("touch target contract is at least 44 logical points", () => {
  if (KlippLayout.minTapTarget < 44 || KlippLayout.minTouchTarget < 44) {
    throw new Error("Klipp interactive targets must be at least 44 logical points");
  }
});

Deno.test("web CSS stays aligned with canonical TypeScript brand tokens", async () => {
  const css = await Deno.readTextFile(new URL("../src/global.css", import.meta.url));
  const expectedTokens = [
    `--klipp-cobalt: ${KlippColors.cobalt};`,
    `--klipp-cobalt-strong: ${KlippColors.cobaltDark};`,
    `--klipp-coral: ${KlippColors.coral};`,
    `--klipp-coral-strong: ${KlippColors.coralDark};`,
    `--app-hint: ${KlippColors.muted};`,
    `--app-muted: ${KlippColors.muted};`,
    `--app-danger: ${KlippColors.danger};`,
  ];
  for (const token of expectedTokens) {
    if (!css.includes(token)) {
      throw new Error(`Web CSS token drift detected: ${token}`);
    }
  }
});
