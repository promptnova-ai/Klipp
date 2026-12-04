# Klipp Caribbean Utility + RootNative UI implementation standard

This document is the visual acceptance contract for the Klipp Expo / React Native app.

## Sources of truth

- **Brand and screen structure:** `feat/caribbean-utility-standalone` in this repository, especially `app/src/theme/tokens.ts`, `app/src/theme/themes.ts`, `app/src/design-system/components/index.tsx`, `app/src/lib/service-art.ts` and the role route groups.
- **Interaction and component architecture:** [RootNative UI](https://github.com/rootnative/ui), using its React Native/Expo card, button, chip, sheet, state-layer and motion patterns. Klipp's current implementations are adapted to the Caribbean theme and existing Expo UI primitives.
- **Authentication patterns:** Expo App Template patterns adapted to Klipp's current Supabase Auth and Expo Router setup.

Do not merge the old Caribbean branch wholesale: it is a historical snapshot with substantial divergence from the current application. Port its visual system and reusable patterns into the current branch instead.

## Brand tokens

- Cobalt: `#3D5AFE`; cobalt dark: `#3048D8`.
- Coral: `#FF7058`; coral dark: `#E65C45`.
- Mint: `#BCEBD8`.
- Ivory canvas: `#F7F5F0`.
- Ink: `#171B2D`; white surface: `#FFFFFF`.
- Muted: `#72778A`; border: `#E8E5DE`.

Role accents: Client = cobalt, Klipp PRO = coral, Admin = cobalt. This matches `RoleThemes` in `app/src/lib/brand.ts`; role changes accent and semantic emphasis, never the underlying page template. Success, warning and danger remain semantic status colors and must not be repurposed as brand accents.

## Shared UI and motion

Use the existing shared primitives in `app/src/components/ui-primitives.tsx` for cards, buttons, fields, chips, choice cards, segmented controls, accordions, switches, bottom sheets, confirmations, empty states and skeletons. Use `MotionPressable` for tactile press feedback and `ScreenEntrance` for route transitions.

- Keep animation short and purposeful; respect OS reduced-motion preferences.
- Keep touch targets at least 44–48pt and preserve accessibility labels/state.
- Use the shared radii, spacing, typography, shadows and semantic colors.
- Reuse the same screen composition across Client, PRO and Admin; only role accents change.
- Use distinct profession photography through the service-art mapping rather than generic repeated placeholders.
- Keep RootNative packages pinned to the versions already validated by the lockfile and CI. Do not upgrade alpha packages or add new native dependencies without checking Expo SDK 58 compatibility and iOS/Android build impact.

## Release gate

A source audit is not visual sign-off. Review every route on web and native layouts, including safe areas, keyboard, scrolling, sheets, navigation, disabled/loading/error/empty states, and responsive widths. Run lint, TypeScript, and iOS/Android/web exports. Do not merge or deploy to production based only on token changes.
