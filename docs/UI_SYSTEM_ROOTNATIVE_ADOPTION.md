# Klipp UI system — RootNative-inspired adoption

## Decision

Klipp uses RootNative UI as the architectural and interaction reference, not as a replacement for Klipp's brand. The app keeps the Caribbean Energy palette, role accents (Client cobalt, PRO coral, Admin cobalt), DOP pricing and its existing Expo Router / React Native architecture.

The implementation installs `@rootnative/core`, `@rootnative/components` and `@rootnative/inertia` in `app/package.json` and the lockfile. The root app layout uses RootNative `ThemeProvider` and `PortalHost`; the shared primitives in `app/src/components/ui-primitives.tsx` adapt RootNative buttons, cards, chips, dialogs, menus, search, switches, text fields and bottom sheets to Klipp's role-aware visual contract. The navigation shell uses the RootNative `NavigationBar`. Klipp-owned tokens and wrappers remain the compatibility layer so screens keep their existing Expo Router, Supabase and business logic. This is a real runtime integration, not only a visual reference. It still requires CI and device validation before production release.

## Reference repositories

- RootNative UI (MIT): https://github.com/rootnative/ui
- RootNative components: https://www.npmjs.com/package/@rootnative/components
- RootNative CLI: https://www.npmjs.com/package/@rootnative/cli
- Supplementary Expo UI patterns (MIT): https://github.com/almasriprojects/expo-ui-kit

No third-party logo, illustration or proprietary asset is copied into Klipp.

## Token contract

| Category | Klipp source | Rule |
|---|---|---|
| Colour | KlippColors, RoleThemes | Use semantic names; avoid one-off hex values in screens |
| Typography | KlippTypography | Display, headline, title, body, label and caption hierarchy |
| Spacing | KlippSpacing, KlippLayout | Four-point spacing scale; consistent page gutters and content widths |
| Shape | KlippShape | Shared card, panel, control, input, sheet and dialog radii |
| Elevation | KlippElevation | Subtle card and modal hierarchy; avoid excessive shadows |
| Motion | KlippMotion | Short feedback/transition durations; reduced-motion support |
| State | KlippState | Pressed, hovered, disabled and selected states |
| Role theme | RoleThemes.client/pro/admin | Preserve meaning of each actor throughout the app |

## Shared interaction primitives

ui-primitives.tsx exposes the app-level components:

- ScreenEntrance: short screen entry animation, respecting OS reduce-motion.
- MotionPressable: shared tactile press feedback, respecting OS reduce-motion.
- SurfaceCard: default, outlined, muted and raised surfaces.
- SectionHeading, StatusPill, PrimaryButton: reusable hierarchy, state and action patterns.
- KlippTextField: labelled input, helper and error pattern.
- KlippChip: compact category and selection control.
- KlippSegmentedControl: horizontally scrollable section switching.
- KlippSelect: accessible select control using a mobile bottom sheet.
- KlippAccordion: animated disclosure with expanded state announcement.
- KlippBottomSheet: mobile-first sheet for details and secondary flows.
- KlippConfirmDialog: standard action confirmation.
- EmptyState, SkeletonBlock: standard empty and loading foundations.

## UX rules — Uber and Airbnb references

1. One obvious next action. The primary action should be visually stronger than secondary actions; destructive actions stay visually distinct.
2. Progressive disclosure. Long forms and secondary information collapse behind a clear heading. Never hide a required step without an obvious way to expand it.
3. Map and location stay contextual. The customer booking and tracking flows keep location/map content close to the relevant decision.
4. Price and duration stay visible. Show DOP prices, expected duration and the selected service mode before the customer confirms.
5. Bottom sheets for focused choices. Service details, option lists and confirmation flows use the shared sheet/dialog patterns where this does not remove existing business gestures.
6. Preserve role context. Client, PRO and Admin have distinct semantic accents; status text must remain readable without relying on colour alone.
7. Thumb reach and touch size. Primary actions and navigation targets use consistent touch dimensions and comfortable spacing.
8. Motion is functional, not decorative. Use brief state feedback, never delay task completion, and honor the system reduced-motion preference.
9. No inert controls. Do not add social-login buttons, menu items or settings until they are connected to real behavior.
10. Accessibility is part of the design. Controls announce labels, selection, expanded and disabled states; preserve keyboard focus and readable contrast.

## Implementation boundary

This UI branch changes app presentation and shared components only. It does not modify Supabase schema, RLS, Edge Functions, Stripe, Connect, payment lifecycle, payout behavior or production configuration. Do not merge or deploy this branch until its CI and device visual review pass.
