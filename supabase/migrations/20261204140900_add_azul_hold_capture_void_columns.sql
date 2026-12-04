ALTER TYPE public.payment_status ADD VALUE IF NOT EXISTS 'voided';

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS azul_order_id text,
  ADD COLUMN IF NOT EXISTS captured_at timestamptz,
  ADD COLUMN IF NOT EXISTS void_required_at timestamptz,
  ADD COLUMN IF NOT EXISTS void_enqueued_at timestamptz,
  ADD COLUMN IF NOT EXISTS void_attempted_at timestamptz,
  ADD COLUMN IF NOT EXISTS voided_at timestamptz,
  ADD COLUMN IF NOT EXISTS post_attempted_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS payments_azul_order_id_unique
  ON public.payments (azul_order_id)
  WHERE provider = 'azul' AND azul_order_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS payments_azul_void_queue_idx
  ON public.payments (void_required_at, void_enqueued_at)
  WHERE provider = 'azul' AND status = 'held' AND void_required_at IS NOT NULL;

COMMENT ON COLUMN public.payments.azul_order_id IS 'AZUL provider transaction identifier returned by a successful HOLD request.';
COMMENT ON COLUMN public.payments.captured_at IS 'Timestamp when AZUL confirmed the POST capture operation.';
COMMENT ON COLUMN public.payments.void_required_at IS 'AZUL authorization or recent capture must be reversed with VOID.';
COMMENT ON COLUMN public.payments.void_attempted_at IS 'Timestamp of the single automated AZUL VOID attempt; uncertain attempts require reconciliation.';
COMMENT ON COLUMN public.payments.voided_at IS 'Timestamp when AZUL confirmed a VOID operation.';
COMMENT ON COLUMN public.payments.post_attempted_at IS 'Timestamp of the single automated AZUL POST capture attempt; uncertain attempts require reconciliation.';
