# Klipp full-app UI audit matrix

This matrix is the review checklist for the RootNative-inspired visual pass. "Updated" means the shared visual system or a route-specific interaction has been applied; it does not mean that final iOS/Android screenshot QA has passed. The follow-up consistency pass now uses the shared role-aware controls for the main client, PRO and admin forms and actions.

The second interaction pass also standardizes the client/professional chat surfaces, account sign-out confirmation, notification preferences, saved-address controls, authentication fields, PRO request cards and admin order detail disclosure. Functional data and booking transitions were kept in their existing handlers.

## Application routes

| Area | Route / screen | UI treatment in this pass | Status / next validation |
|---|---|---|---|
| Auth | /(auth)/login | Shared Klipp fields and submit action; password visibility control; role-aware auth shell | Apple/Google remain separate provider integration; validate keyboard and recovery flow |
| Auth | /(auth)/register | Shared fields and submit action; client/professional role choice retained | Validate keyboard, errors, confirmation email and narrow widths |
| Auth / PRO | /(auth)/pro-register | Four-step wizard with shared fields/actions, KlippSelect transport picker, KlippChoiceCard profession selection and responsive pricing/time controls | Validate each profession-specific branch, keyboard and all step branches |
| Session | / | Existing role-aware session redirect retained | Test signed-out, client, PRO and admin destinations |
| Client | /(client) | Search/category discovery retained; service detail uses shared bottom sheet | Validate sheet sizing, safe area and booking selection |
| Client | /(client)/new-booking | Booking sections use shared animated accordion | Test every service type, tier, time mode, address and professional selection |
| Client | /(client)/addresses | Shared accordion, labelled fields, primary actions, address surfaces and empty state; GPS/location picker unchanged | Test permission denied, GPS available, reverse-geocoding and validation |
| Client | /(client)/bookings | Chat moved to shared bottom sheet; booking, payment, review, status and realtime data logic retained | Test deep-linked chat, long conversations, keyboard and booking lifecycle states |
| Client | /(client)/tracking | Shared role header, segmented status surfaces, shared ETA/professional/destination cards, collapsible order history and shared back action | Validate map, missing/stale GPS, live ETA and history on device |
| Client | /(client)/notifications | Preference switches collapsed into shared accordion; device registration, unread state and notification actions unchanged | Test push permissions and web/mobile behavior |
| Client | /(client)/account | Account overview rebuilt with role badge, reusable cards and confirmation before signing out | Test sign-out and role-specific styling |
| PRO | /(pro) | Request cards use shared surfaces/status badges/actions; full-screen offer keeps expiry, swipe-to-accept and hold-to-reject | Preserve gestures; test expiry and accessibility |
| PRO | /(pro)/agenda | Booking cards/status pills standardized; client chat uses shared bottom sheet; equipment confirmation uses shared dialog | Test chat deep link, presence, confirm/cancel and busy states |
| PRO | /(pro)/profile | Shared fields, cards, verification status pills, coverage radius segmented control, choice cards, accordion sections and sign-out confirmation | Validate one-profession rule, price fields, media picker and coverage map |
| PRO | /(pro)/notifications | Same role-aware notification center | Test unread badge/preferences |
| Admin | /admin | Admin section navigation uses shared segmented control; cobalt is role-token driven | Test permissions and long section labels |
| Admin | Operations | Filters use shared segmented control; selected order details are collapsible; intervention actions and safeguards retained | Test permissions, candidate lists, destructive confirmations and map |

## Navigation and shared shell

- Client and PRO tab bars now use role-specific active tint, common inactive tint, consistent icon/label sizing, keyboard hide behavior and platform-aware vertical sizing.
- Shared role header removes redundant nested page gutters by default; inset is available for layouts such as Account that do not provide page padding.
- Screen entrances and press feedback respect operating-system reduced-motion.
- The admin page uses the same horizontal segmented-control contract as other section switches.
- Client search, category filters, service selection, booking date/time/professional choices and review controls use shared search, chip, choice, field and button primitives.
- Web root document declares the correct Dominican Spanish locale, Spanish-language metadata and Klipp page title, while preserving Expo SDK 58 `headNodes` / `bodyNodes` hydration content.
- PRO onboarding, profile, availability and agenda use shared teal-accented fields, choices, selectors, switches, status badges and action buttons.
- Admin catalog, permissions, account roles, order interventions and issue forms use shared violet-accented selectors, fields, status badges and action buttons.
- Notification preference switches and notification rows use shared accessible controls and reduced-motion press feedback.
- Legacy web tabs and route redirects are retained until their live usage is verified; do not remove them based only on filename.

## Cross-platform visual QA checklist

Test at minimum:
- iOS: 390×844 and 430×932 logical point viewports.
- Android: 360×800 and 412×915 logical point viewports.
- Web: 1280×800 and 1440×900.
- Keyboard open/closed, safe-area top/bottom, long names, long translated text, empty/loading/error/success states.
- Reduced motion enabled and disabled.
- Dynamic content: 99+ notification badge, long addresses, multiple booking cards, many pricing tiers, long admin section names.
- Modal and sheet close via backdrop, system back and visible close affordance.
- Screen reader labels and expanded/selected/disabled state announcements.
- Tap targets and scroll behavior on smaller phones.

## Outstanding review

- No device screenshot comparison is claimed by this branch yet. Capture approved screenshots after CI succeeds and compare the same viewport before/after.
- Confirm TypeScript, targeted lint, Expo JavaScript exports for iOS/Android and web export through GitHub Actions on the draft PR; the workflow includes the localized root document, PRO profile, agenda, requests and admin operations routes.
- Validate the iOS and Android native builds before considering a direct RootNative package dependency.
- Social sign-in providers and payment UX remain separate integration work; this visual pass must not imply OAuth or Stripe is configured.


## Follow-up consistency pass — 2026-12-03

The second visual pass removed remaining ad hoc text fields and standard action buttons from the principal route components. Shared search, choice cards, role-accented selectors, switch rows, confirmations, status pills and surface cards now cover Client discovery/booking/reviews/tracking, PRO onboarding/profile/agenda/requests, Notifications and Administration. The two intentional long-press/swipe offer gestures remain custom because their interaction semantics are essential to the PRO response flow.

This is source-level coverage, not a claim that every device viewport or native gesture has been accepted. The expanded GitHub Actions workflow runs targeted lint on the changed screen families plus TypeScript and web export. Screenshot comparison and real-device QA remain release gates.


## Web document and native bundle QA — 2026-12-03

The preview HTML initially exposed an English root document for a Spanish Dominican market. Added `src/app/+html.tsx` with `lang="es-DO"`, Spanish page metadata and explicit theme colour, retaining the SDK 58 server document nodes required for hydration. CI now lints this root document and exports JS bundles for iOS and Android as well as web. Native bundle export is not a substitute for installing/running on physical devices; device screenshot QA remains outstanding.


## Legacy visual cleanup — 2026-12-04

- Removed the unused Expo starter visual layer: ThemedText, ThemedView, HintRow, WebBadge, the starter Collapsible, AnimatedIcon/SplashOverlay assets and the old useTheme/useColorScheme wrappers. The legacy NativeTabs starter implementations were also removed; active role layouts use RootNativeTabBar.
- Removed the orphaned pre-Expo ProfessionalDashboard screen from the repository root. The supported application entry point is `app/` with Expo Router.
- The root app now imports the canonical web tokens directly. Browser theme metadata, native splash canvas and Android adaptive icon canvas match the Caribbean ivory surface.
- Native and web location, coverage, tracking and admin operations maps now use Klipp semantic brand tokens instead of the former generic blue-grey palette. Notification accent colors also use canonical cobalt/coral tokens.
- Admin support article, search, reply, resolution and refund forms now use shared RootNative text/search fields. The user support composer and web coordinate picker use the same shared field/button primitives.
- Authentication dark showcase colours now reference the dark semantic palette tokens; official Google sign-in brand colours remain intentionally provider-specific.

## Remaining intentional custom UI

- Layout-only `StyleSheet` definitions remain in route screens to express composition and responsive geometry; these are not legacy theme layers. Their colours and component surfaces must use Klipp tokens/shared primitives.
- The PRO swipe-to-accept and press-and-hold-to-reject controls remain custom because their gesture semantics are core product behavior; they are not generic legacy buttons.
- Native map SDK marker/status colours retain semantic warning/danger states where appropriate. Map canvas, active-route accents and overlays use Klipp tokens.
- This audit is source-level. The CI run and browser/device screenshot review remain required before declaring the transformation complete.


## Final source sweep — 2026-12-04

- Replaced the remaining raw support/admin text inputs and the web location coordinate controls with the RootNative-backed KlippTextField/KlippSearchField/PrimaryButton primitives. The shared accordion disclosure now uses MotionPressable feedback.
- Removed unused Expo starter images (Expo logo/badges/glow and starter tab icons), the reset-project script/command, and the orphaned pre-Expo professional dashboard.
- Audited the active route screen components: no direct raw TextInput controls remain in the main route screens. The only raw gesture surfaces retained are the PRO slide-to-accept and hold-to-reject controls, plus the foundational Pressable implementation inside MotionPressable.
- Audited remaining literal colours: map surfaces and active route accents use Klipp semantic tokens; amber/red remain only for warning/danger states; Google sign-in retains Google's provider-owned blue and border styling.
- CI run 47334599170 completed successfully for lint, TypeScript, iOS export, Android export and web export on commit `bf6948c`. Subsequent changes were cleanup-only removals of confirmed-unused starter assets/scripts and obsolete CSS aliases; a fresh run for the very latest branch head has not yet been returned.
- Vercel has not generated a deployment for the latest branch head. The Vercel deployment API returned a daily free-tier quota limit (more than 100 deployments; retry after 24 hours), so no current preview can be visually verified from that deployment. The existing READY preview is older and must not be used as evidence of the final result.
