# Klipp full-app UI audit matrix

This matrix is the review checklist for the RootNative-inspired visual pass. "Updated" means the shared visual system or a route-specific interaction has been applied; it does not mean that final iOS/Android screenshot QA has passed.

The second interaction pass also standardizes the client/professional chat surfaces, account sign-out confirmation, notification preferences, saved-address controls, authentication fields, PRO request cards and admin order detail disclosure. Functional data and booking transitions were kept in their existing handlers.

## Application routes

| Area | Route / screen | UI treatment in this pass | Status / next validation |
|---|---|---|---|
| Auth | /(auth)/login | Shared Klipp fields, password visibility, email/password and Apple/Google OAuth actions | Configure Supabase provider credentials/redirect allowlists; validate web + iOS + Android callbacks, keyboard and recovery flow |
| Auth | /(auth)/register | Shared fields and submit action; client/professional role choice retained; Apple/Google OAuth offered only for client registration | Validate provider callback, profile role creation, keyboard, errors, confirmation email and narrow widths |
| Auth / PRO | /(auth)/pro-register | Existing 4-step wizard retained; animated step transition and tokenized states; transport choice now uses KlippSelect | Validate picker, keyboard and all step branches |
| Session | / | Existing role-aware session redirect retained | Test signed-out, client, PRO and admin destinations |
| Client | /(client) | Search/category discovery retained; service detail uses shared bottom sheet | Validate sheet sizing, safe area and booking selection |
| Client | /(client)/new-booking | Booking sections use shared animated accordion | Test every service type, tier, time mode, address and professional selection |
| Client | /(client)/addresses | Shared accordion, labelled fields, primary actions, address surfaces and empty state; GPS/location picker unchanged | Test permission denied, GPS available, reverse-geocoding and validation |
| Client | /(client)/bookings | Chat moved to shared bottom sheet; booking, payment, review, status and realtime data logic retained | Test deep-linked chat, long conversations, keyboard and booking lifecycle states |
| Client | /(client)/tracking | Shared role header and collapsible order history; ETA/map/professional/destination remain contextual | Validate map, missing/stale GPS, live ETA and history on device |
| Client | /(client)/notifications | Preference switches collapsed into shared accordion; device registration, unread state and notification actions unchanged | Test push permissions and web/mobile behavior |
| Client | /(client)/account | Account overview rebuilt with role badge, reusable cards and confirmation before signing out | Test sign-out and role-specific styling |
| PRO | /(pro) | Request cards use shared surfaces/status badges/actions; full-screen offer keeps expiry, swipe-to-accept and hold-to-reject | Preserve gestures; test expiry and accessibility |
| PRO | /(pro)/agenda | Booking cards/status pills standardized; client chat uses shared bottom sheet; equipment confirmation uses shared dialog | Test chat deep link, presence, confirm/cancel and busy states |
| PRO | /(pro)/profile | Portfolio, profession/pricing and availability sections use shared accordion | Validate one-profession rule, price fields, media picker and coverage map |
| PRO | /(pro)/notifications | Same role-aware notification center | Test unread badge/preferences |
| Admin | /admin | Admin section navigation uses shared segmented control; violet is role-token driven | Test permissions and long section labels |
| Admin | Operations | Filters use shared segmented control; selected order details are collapsible; intervention actions and safeguards retained | Test permissions, candidate lists, destructive confirmations and map |

## Navigation and shared shell

- Client and PRO tab bars now use role-specific active tint, common inactive tint, consistent icon/label sizing, keyboard hide behavior and platform-aware vertical sizing.
- Shared role header removes redundant nested page gutters by default; inset is available for layouts such as Account that do not provide page padding.
- Screen entrances and press feedback respect operating-system reduced-motion.
- The admin page uses the same horizontal segmented-control contract as other section switches.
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
- Confirm web export and TypeScript checks through GitHub Actions on the draft PR.
- Validate the iOS and Android native builds before considering a direct RootNative package dependency.
- Social sign-in providers and payment UX remain separate integration work; this visual pass must not imply OAuth or Stripe is configured.


## Social authentication follow-up

Apple and Google OAuth client flows are wired in the follow-up branch. See [AUTH_SOCIAL_PROVIDER_SETUP.md](./AUTH_SOCIAL_PROVIDER_SETUP.md) for provider configuration and the web/native QA matrix. The application code alone does not activate either provider: Supabase credentials, callback allowlists and Apple/Google developer-console setup remain external release prerequisites.
