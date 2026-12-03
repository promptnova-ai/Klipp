# Klipp full-app UI audit matrix

This matrix is the review checklist for the RootNative-inspired visual pass. "Updated" means the shared visual system or a route-specific interaction has been applied; it does not mean that final iOS/Android screenshot QA has passed.

## Application routes

| Area | Route / screen | UI treatment in this pass | Status / next validation |
|---|---|---|---|
| Auth | /(auth)/login | Existing auth composition tokenized; shared field/button colours aligned | Review social auth separately; no social controls until provider actions exist |
| Auth | /(auth)/register | Same auth shell and semantic role selection | Validate keyboard, errors and narrow widths |
| Auth / PRO | /(auth)/pro-register | Existing 4-step wizard retained; animated step transition and tokenized states; transport choice now uses KlippSelect | Validate picker, keyboard and all step branches |
| Session | / | Existing role-aware session redirect retained | Test signed-out, client, PRO and admin destinations |
| Client | /(client) | Search/category discovery retained; service detail uses shared bottom sheet | Validate sheet sizing, safe area and booking selection |
| Client | /(client)/new-booking | Booking sections use shared animated accordion | Test every service type, tier, time mode, address and professional selection |
| Client | /(client)/addresses | Add-address form uses shared accordion; GPS and location picker preserved | Test location denied, GPS available, saved addresses and validation |
| Client | /(client)/bookings | Existing booking cards, states, chat and review logic retained under semantic theme | Test pending, active, completed, cancelled and review states |
| Client | /(client)/tracking | Real-time map, ETA and status timeline retained | Validate map, missing/stale location and live updates on device |
| Client | /(client)/notifications | Existing role-themed notification center, preferences and unread states retained | Test push permissions and web/mobile behavior |
| Client | /(client)/account | Shared role header and semantic account/sign-out surfaces | Validate header inset and sign-out |
| PRO | /(pro) | Incoming request full-screen interaction retained: expiry, swipe-to-accept and hold-to-reject | Preserve gesture semantics; test expiry and accessibility |
| PRO | /(pro)/agenda | Equipment confirmation uses shared KlippConfirmDialog | Test confirm, cancel and busy states |
| PRO | /(pro)/profile | Portfolio, profession/pricing and availability sections use shared accordion | Validate one-profession rule, price fields, media picker and coverage map |
| PRO | /(pro)/notifications | Same role-aware notification center | Test unread badge/preferences |
| Admin | /admin | Admin section navigation uses shared segmented control; violet is role-token driven | Test permissions and long section labels |
| Admin | Operations | Existing operations dashboard and order details retained, shared semantic surfaces | Test staff permissions and destructive confirmations |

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
