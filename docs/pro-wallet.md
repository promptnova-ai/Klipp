# Klipp PRO Wallet

## Purpose

The professional app shows a wallet-style balance in DOP. The balance is a
ledger-backed accounting record, not a bank deposit or a promise that cash-out
is currently available.

## Money lifecycle

1. The professional can move the booking through the authenticated state machine. Completion is rejected until at least three minutes have elapsed since the authenticated service-start event.
2. The booking must have an accepted professional assignment, authenticated PRO events for en-route, arrival, start and completion, and matching timestamps in the immutable status history.
3. The client alone can confirm a completed service. Confirmation is rejected unless a captured payment is verified by its provider adapter, its amount and DOP currency exactly match the booking, and no refund/reconciliation hold exists.
4. Stripe reports a successful capture as `payments.status = 'held'` in the current Checkout flow. AZUL must persist the verified merchant order number, RRN, response code, HMAC verification timestamp, captured amount and DOP currency. The wallet does not require the payment enum to become `released`; `held` is an internal captured-payment state, not escrow.
5. Only after the client's confirmation event is recorded does the database trigger post one `earning_credit` for `bookings.pro_payout_dop`. A unique index allows at most one earning per booking, regardless of payment retries.
6. A payment refund creates a compensating `refund_reversal`; ledger rows are never edited or deleted.
7. The app reads available balance, pending amount, lifetime net earnings, daily earnings and recent transactions through `get_my_pro_wallet()`.

Available balance is the sum of ledger credits minus ledger debits. A withdrawal
request creates a debit hold immediately, so the same funds cannot be requested
twice. If the payout provider reports failure, a compensating credit releases
the hold. A successful provider confirmation marks the request paid; it does
not add another debit because the hold already reserved the funds.

## Security

- Wallet tables have RLS enabled and no direct grants to `anon` or `authenticated`.
- Client roles cannot directly INSERT/UPDATE/DELETE bookings or insert/update/delete booking-status events. Booking mutations go through the authenticated state-machine RPC.
- The database rejects self-bookings, non-positive prices, out-of-range commissions and payout/commission values that do not match the stored commission formula. Missing commission configuration defaults to 7%, not the stale 20% fallback.
- Booking-status history and wallet ledger are append-only. Service-role REST writes to the status history are revoked; wallet inserts pass a database validation trigger.
- The ledger rejects earning credits unless the database independently validates the booking, PRO/client actor history, elapsed service time, accepted assignment, verified payment, exact amount and single-capture rule.
- Manual wallet adjustments are disabled until a separately audited finance RPC exists.
- Privileged wallet implementations live in the non-exposed `private` schema. Public read/request wrappers run as `SECURITY INVOKER`.
- The wallet summary checks `auth.uid()` and only returns the signed-in professional's data.
- The withdrawal RPC requires an approved provider beneficiary and an enabled
  platform flag. The default configuration is `withdrawals_enabled = false`
  and a minimum withdrawal of RD$ 1,000.

## Current rollout state

The wallet schema and read path are installed in the QA project. Withdrawals
remain disabled. No payout provider has been connected and no real money can
be withdrawn from this feature yet. Do not enable the flag until Klipp has a
contracted, KYB-approved payout provider, a verified beneficiary onboarding
flow, webhook signature verification, reconciliation and operational support
for failed/late transfers.

## Migrations

- `20261203093000_pro_wallet_ledger_and_withdrawals.sql`
- `20261203100000_pro_wallet_ledger_append_only.sql`
- `20261203101500_pro_wallet_withdrawal_beneficiary_snapshot.sql`
- `20261203102000_pro_wallet_withdrawal_idempotency_and_rpc.sql`
- `20261203103000_pro_wallet_ledger_comment.sql`
- `20261203110000_pro_wallet_earning_eligibility_hardening.sql`
- `20261203111000_booking_completion_confirmation_guards.sql`
- `20261203111500_fix_booking_confirmed_notification.sql`
- `20261203112000_revoke_direct_booking_mutations.sql`
- `20261203112500_wallet_payment_proof_fail_closed.sql`
- `20261203113000_wallet_dashboard_metrics_consistency.sql`

## QA checks

- A verified Stripe capture in `held` state plus a client-confirmed booking posts one wallet credit.
- A payment with a mismatched amount/currency, unknown provider, missing signed-webhook proof, or refund/reconciliation flag cannot be confirmed for payout.
- More than one valid captured payment for the same booking fails closed.
- The PRO cannot jump directly to completion/confirmation; early completion before the three-minute minimum is rejected.
- The client cannot mark a service completed; only the assigned PRO can complete it, and only the booking's client can confirm it.
- Confirmation requires an accepted professional assignment and a valid captured payment.
- The status-event actor chain and timestamps must match the booking's start/completion/confirmation timestamps.
- Replaying the payment/booking trigger does not duplicate the credit; a unique index limits one earning per booking.
- A refund posts one compensating debit equal to the original earning.
- A completed booking with a held payment appears as pending, not available, until the client confirms.
- Direct client SELECT/INSERT/UPDATE/DELETE on wallet tables is denied.
- Direct client booking mutations and status-event inserts are denied; authenticated RPCs remain the only state-change path.
- A user can only read their own wallet summary.
- Withdrawal request fails while the feature flag is disabled.
- A withdrawal request reserves the amount; a failed payout releases it.
- A successful payout marks the request paid without debiting the ledger twice.


## Fraud boundary and residual risk

These controls prevent a single professional from creating an earning by editing a balance, inserting a fake status event, changing a booking directly, replaying a webhook, using an unknown payment provider, or submitting mismatched/duplicate captures. They also require a distinct authenticated client account to confirm the service.

They do not cryptographically prove that physical work occurred. A colluding client and professional, or a compromised client account, could still attest to a fictitious service after the minimum elapsed time. Before live payouts, consider risk-based geofence checks at arrival/start/end, a client-issued completion PIN, device/account velocity checks, evidence retention with privacy controls, and manual review of anomalous bookings. Do not treat GPS or a PIN alone as proof.


## Stripe refund/dispute release blocker

The Stripe webhook implementation in the separate Checkout PR currently handles Checkout success/failure and PaymentIntent success/failure. It does not yet process `charge.refunded` or dispute lifecycle events. The database can append a refund reversal when a payment is moved to `refunded`, and this database path has been tested, but the live provider-to-database refund event path has not.

Therefore **do not enable wallet withdrawals or merge a live payout provider until signed Stripe refund and dispute webhooks are implemented and tested**, including full/partial refunds, duplicate and out-of-order events, dispute opened/won/lost, and withdrawal blocking while a dispute is unresolved. A refund arriving after an earning was credited must reverse or freeze that earning before funds can be withdrawn.
