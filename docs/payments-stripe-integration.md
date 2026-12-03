# Stripe Payments — Klipp Spain platform

## Product decision
The company operating Klipp will be established in Spain. Stripe Payments is the primary customer payment provider. The MVP's first operating market remains the Dominican Republic; the customer charge currency remains DOP (Dominican peso), while the Spanish Stripe account settles to its eligible bank settlement currency (normally EUR unless Stripe approves another settlement currency).

Stripe lists DOP as a supported two-decimal card presentment currency. A Spanish Stripe account can accept international customers, subject to account underwriting, risk review, payment-method availability and Stripe's account-country rules. A customer's bank may apply its own FX fee. Do not promise that every local payment method is available in every currency.

## Production booking lifecycle
The production app creates a booking in `requested`. A professional accepts the offer, and the database changes the booking to `awaiting_payment` after locking the accepted professional tariff and 7% commission. Klipp then allows the customer to pay. Only a verified successful Stripe webhook moves that booking to `scheduled`.

The QA branch's `payment_pending` lifecycle is not used by this integration; it is incompatible with the current production enum and was not copied.

## Payment flow
1. Authenticated client invokes `stripe-create-checkout-session` with only `bookingId`.
2. Edge Function validates the JWT with Supabase Auth and calls `create_stripe_payment_attempt`. Postgres verifies ownership, accepted professional, `awaiting_payment` status and authoritative price.
3. Edge Function creates a Stripe Checkout Session in DOP using the server-calculated amount and an idempotency key tied to the payment row. The client never supplies amount, currency, commission or recipient.
4. Client opens the hosted Stripe Checkout page. Klipp does not collect or store card details.
5. Stripe sends signed webhooks to `stripe-webhook`. The function verifies the raw-body HMAC signature and checks test/live mode.
6. Webhook links the PaymentIntent to the payment row and calls `process_stripe_webhook_event`. The DB records each Stripe event id exactly once, checks currency, amount, payment expiry and booking state, and transitions a valid booking to `scheduled`.
7. Late, mismatched or otherwise invalid captures are held and marked for refund reconciliation; they never trigger the service.
8. The app reloads the booking when the customer returns from Checkout. The success URL is not treated as proof of payment.

## Edge Function secrets
Configure separately in each Supabase environment:
- `STRIPE_SECRET_KEY` — test key in QA, live key only after release approval.
- `STRIPE_WEBHOOK_SECRET` — signing secret for that environment's endpoint.
- `STRIPE_MODE` — exactly `test` or `live`, matching the key and webhook endpoint.
- `STRIPE_CHECKOUT_SUCCESS_URL` — HTTPS return page on the official Klipp app domain.
- `STRIPE_CHECKOUT_CANCEL_URL` — HTTPS cancellation/return page on the official Klipp app domain.

Never place secret keys in Expo environment variables or the client bundle. Configure webhook endpoint:
`https://<project-ref>.supabase.co/functions/v1/stripe-webhook`
Subscribe to:
- `checkout.session.completed`
- `checkout.session.async_payment_succeeded`
- `checkout.session.async_payment_failed`
- `payment_intent.succeeded`
- `payment_intent.payment_failed`

## Stripe Connect and professional payouts — separate release gate
Customer collection with Stripe Payments does not automatically authorize payouts to professionals in the Dominican Republic. Stripe's cross-border Connect rules require the platform and connected accounts to be in supported countries and the exact funds flow to be enabled for the platform. Dominican Republic is not listed as a standard Stripe account country. Stripe Global Payouts shows DOP local ACH as a destination rail, but its Spanish product page currently reports Global Payouts is not available in Spain. Therefore neither Connect nor Global Payouts is assumed available for this Spanish platform paying Dominican professionals.

Do not create Dominican connected accounts or move funds cross-border until Stripe confirms the exact Spain-to-Dominican-Republic platform/payout arrangement in writing. Until then, Klipp needs a legally reviewed local payout provider or bank payout process. This release does not implement transfers, split charges, escrow or automated professional payouts.

## Launch checklist
- Verify Spanish legal entity, beneficial owners, business model, service categories and bank account in Stripe Dashboard.
- Use test keys and a test webhook endpoint in QA only.
- Set HTTPS return URLs on the canonical Klipp domain.
- Run card success, decline, 3DS/SCA, duplicate webhook, out-of-order webhook, timeout, checkout expiry, late success, amount mismatch, currency mismatch and booking cancellation tests.
- Verify that a customer cannot pay another user's booking or supply a modified amount.
- Confirm Stripe pricing, cross-border card fees, FX, VAT/tax treatment, refund/cancellation terms and chargeback operations.
- Obtain written Stripe confirmation for the professional payout path before launch.
- Only enable live mode after QA tests and operational/legal approval.

## Current implementation boundary
The branch contains the Stripe Checkout client flow, Edge Functions, signature tests and a production-compatible database migration. It is not deployed to production and no live Stripe keys, webhook secrets or payments were used. The migration must be reviewed and applied to QA first; production stays unchanged until acceptance.


## Funds custody and payout warning
The database payment status `held` is Klipp's internal accounting state only. It is **not Stripe escrow**, does not ring-fence funds, and does not prevent Stripe from settling the platform balance under its normal schedule. This checkout flow captures the customer payment to the Spanish platform account. It does not split or transfer the professional share.

Stripe's current self-serve Connect cross-border payout documentation allows platform countries in the US, UK, EEA, Canada or Switzerland to pay connected accounts in those same regions. Dominican Republic is outside those regions, so Spain-to-Dominican-Republic Connect payouts are not a self-serve supported route. Stripe says to contact Sales for alternatives. Its Spanish Global Payouts page currently says the product is not available in Spain. The payout route is therefore a launch blocker unless Stripe Sales approves an alternative or Klipp adopts a separate compliant local payout partner.

The production migration and webhook also require `booking_requests.status = 'accepted'` and `bookings.accepted_at IS NOT NULL`; a legacy booking row marked `awaiting_payment` without an accepted professional cannot be charged.


## Release of professional earnings
The current production database has a `payouts` ledger table, but the inspected production lifecycle does not automatically release a payment or create/settle a professional payout when a booking is confirmed. This PR intentionally does not invent a payout mechanism. Before live marketplace launch, add a payout ledger workflow with finance.reconcile authorization, reconciliation reports, payout references, idempotency, failure/reversal handling and an auditable admin action; connect it only to a payout rail that is approved for the Spanish company and Dominican recipients.
