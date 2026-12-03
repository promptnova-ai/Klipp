-- Compatibility guard for environments where the wallet hardening migration
-- was already applied before the production payment schema was inspected.
alter table public.payments
  add column if not exists currency_code text not null default 'DOP',
  add column if not exists provider_amount_dop numeric(10,2),
  add column if not exists auth_hash_verified_at timestamptz,
  add column if not exists refund_required_at timestamptz,
  add column if not exists refund_reason text,
  add column if not exists reconciliation_required_at timestamptz,
  add column if not exists reconciliation_resolved_at timestamptz,
  add column if not exists reconciliation_resolved_by uuid,
  add column if not exists reconciliation_resolution text,
  add column if not exists refunded_at timestamptz,
  add column if not exists provider_refund_id text;
