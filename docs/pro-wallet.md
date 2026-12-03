# Klipp PRO Wallet

## Purpose

The professional app shows a wallet-style balance in DOP. The balance is a
ledger-backed accounting record, not a bank deposit or a promise that cash-out
is currently available.

## Money lifecycle

1. A professional completes a service. Its payout is still pending while the
   booking is in `completed` and the associated payment is `held`.
2. The client confirms completion and the payment is marked `released`.
3. A database trigger posts one `earning_credit` for the professional's
   `bookings.pro_payout_dop`. The unique source key makes webhook retries safe.
4. A payment refund creates a compensating `refund_reversal`; ledger rows are
   never edited or deleted.
5. The app reads available balance, pending amount, lifetime net earnings,
   daily earnings and recent transactions through `get_my_pro_wallet()`.

Available balance is the sum of ledger credits minus ledger debits. A withdrawal
request creates a debit hold immediately, so the same funds cannot be requested
twice. If the payout provider reports failure, a compensating credit releases
the hold. A successful provider confirmation marks the request paid; it does
not add another debit because the hold already reserved the funds.

## Security

- Wallet tables have RLS enabled and no direct grants to `anon` or
  `authenticated`.
- Ledger writes are backend-only; the ledger is append-only, including for
  `service_role` (which may insert compensating entries but cannot update,
  delete or truncate).
- Privileged implementations live in the non-exposed `private` schema.
  Public RPC wrappers run as `SECURITY INVOKER`.
- The wallet summary checks `auth.uid()` and only returns the signed-in
  professional's data.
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

## QA checks

- A released payment plus a confirmed booking posts one wallet credit.
- Replaying the payment/booking trigger does not duplicate the credit.
- A refund posts a compensating debit equal to the original earning.
- A completed booking with a held payment appears as pending, not available.
- Direct client SELECT/INSERT/UPDATE/DELETE on wallet tables is denied.
- A user can only read their own wallet summary.
- Withdrawal request fails while the feature flag is disabled.
- A withdrawal request reserves the amount; a failed payout releases it.
- A successful payout marks the request paid without debiting the ledger twice.
