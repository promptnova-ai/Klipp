-- Stripe Checkout foundation for Klipp.
-- This migration is source-only until explicitly reconciled/applied to QA.
-- DOP is retained as the customer-facing currency; Stripe account/currency
-- eligibility must be verified in the merchant's live Dashboard before launch.

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'DOP',
  ADD COLUMN IF NOT EXISTS amount_minor bigint,
  ADD COLUMN IF NOT EXISTS stripe_checkout_session_id text,
  ADD COLUMN IF NOT EXISTS stripe_payment_intent_id text;

ALTER TABLE public.payments
  DROP CONSTRAINT IF EXISTS payments_currency_code_check;
ALTER TABLE public.payments
  ADD CONSTRAINT payments_currency_code_check
  CHECK (currency ~ '^[A-Z]{3}$');

ALTER TABLE public.payments
  DROP CONSTRAINT IF EXISTS payments_amount_minor_positive;
ALTER TABLE public.payments
  ADD CONSTRAINT payments_amount_minor_positive
  CHECK (amount_minor IS NULL OR amount_minor > 0);

CREATE UNIQUE INDEX IF NOT EXISTS payments_stripe_checkout_session_uidx
  ON public.payments (stripe_checkout_session_id)
  WHERE stripe_checkout_session_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS payments_stripe_payment_intent_uidx
  ON public.payments (stripe_payment_intent_id)
  WHERE stripe_payment_intent_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.stripe_webhook_events (
  event_id text PRIMARY KEY,
  event_type text NOT NULL,
  processed_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.stripe_webhook_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.stripe_webhook_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.stripe_webhook_events TO service_role;

-- Only trusted backend code can create a checkout attempt. The amount is
-- read from the locked booking row; clients never submit amount or currency.
CREATE OR REPLACE FUNCTION public.stripe_create_payment_attempt(
  p_booking_id uuid,
  p_client_id uuid
)
RETURNS TABLE(payment_id uuid, amount_minor bigint, currency text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_booking public.bookings%rowtype;
  v_existing public.payments%rowtype;
  v_payment_id uuid;
  v_minor bigint;
BEGIN
  SELECT * INTO v_booking
  FROM public.bookings
  WHERE id = p_booking_id
    AND client_id = p_client_id
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'booking not found'; END IF;
  IF v_booking.status <> 'awaiting_payment' OR v_booking.pro_id IS NULL THEN
    RAISE EXCEPTION 'booking is not ready for payment';
  END IF;
  IF v_booking.price_dop IS NULL OR v_booking.price_dop <= 0 THEN
    RAISE EXCEPTION 'invalid booking amount';
  END IF;

  v_minor := round(v_booking.price_dop * 100)::bigint;

  SELECT * INTO v_existing
  FROM public.payments
  WHERE booking_id = p_booking_id
    AND status IN ('pending', 'held')
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    IF v_existing.provider <> 'stripe' THEN
      RAISE EXCEPTION 'another payment provider has an active attempt';
    END IF;
    IF v_existing.status = 'held' THEN
      RAISE EXCEPTION 'booking has already been paid';
    END IF;
    IF v_existing.amount_minor IS DISTINCT FROM v_minor
       OR v_existing.currency <> 'DOP' THEN
      RAISE EXCEPTION 'active payment attempt does not match booking amount';
    END IF;
    RETURN QUERY SELECT v_existing.id, v_existing.amount_minor, v_existing.currency;
    RETURN;
  END IF;

  INSERT INTO public.payments (
    booking_id, provider, amount_dop, amount_minor, currency, status
  )
  VALUES (
    p_booking_id, 'stripe', v_booking.price_dop, v_minor, 'DOP', 'pending'
  )
  RETURNING id INTO v_payment_id;

  RETURN QUERY SELECT v_payment_id, v_minor, 'DOP'::text;
END;
$$;

-- Attach a Stripe Checkout Session to the already-created local attempt.
CREATE OR REPLACE FUNCTION public.stripe_attach_checkout_session(
  p_payment_id uuid,
  p_session_id text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF nullif(trim(p_session_id), '') IS NULL THEN
    RAISE EXCEPTION 'checkout session id required';
  END IF;

  UPDATE public.payments
  SET stripe_checkout_session_id = p_session_id,
      updated_at = now()
  WHERE id = p_payment_id
    AND provider = 'stripe'
    AND status = 'pending'
    AND (stripe_checkout_session_id IS NULL OR stripe_checkout_session_id = p_session_id);

  IF NOT FOUND THEN RAISE EXCEPTION 'payment attempt not attachable'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.stripe_mark_payment_failed(
  p_payment_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.payments
  SET status = 'failed', updated_at = now()
  WHERE id = p_payment_id
    AND provider = 'stripe'
    AND status = 'pending';
END;
$$;

-- Idempotent success handler. A verified Stripe webhook is the only caller.
-- The local 'held' state is a marketplace ledger state, not legal escrow.
CREATE OR REPLACE FUNCTION public.stripe_apply_checkout_paid(
  p_event_id text,
  p_event_type text,
  p_session_id text,
  p_payment_intent_id text,
  p_booking_id uuid,
  p_amount_minor bigint,
  p_currency text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_payment public.payments%rowtype;
  v_booking public.bookings%rowtype;
  v_inserted integer;
BEGIN
  INSERT INTO public.stripe_webhook_events(event_id, event_type)
  VALUES (p_event_id, p_event_type)
  ON CONFLICT (event_id) DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  IF v_inserted = 0 THEN RETURN false; END IF;

  SELECT * INTO v_payment
  FROM public.payments
  WHERE id = (SELECT id FROM public.payments
              WHERE stripe_checkout_session_id = p_session_id
                 OR (p_payment_intent_id IS NOT NULL
                     AND stripe_payment_intent_id = p_payment_intent_id)
              LIMIT 1)
    AND provider = 'stripe'
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'payment attempt not found'; END IF;
  IF v_payment.booking_id <> p_booking_id THEN RAISE EXCEPTION 'booking mismatch'; END IF;
  IF v_payment.amount_minor IS DISTINCT FROM p_amount_minor THEN RAISE EXCEPTION 'amount mismatch'; END IF;
  IF upper(v_payment.currency) <> upper(p_currency) OR upper(p_currency) <> 'DOP' THEN
    RAISE EXCEPTION 'currency mismatch';
  END IF;

  SELECT * INTO v_booking
  FROM public.bookings
  WHERE id = v_payment.booking_id
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'booking not found'; END IF;
  IF v_payment.status = 'held' AND v_booking.status = 'scheduled' THEN
    UPDATE public.stripe_webhook_events SET processed_at = now() WHERE event_id = p_event_id;
    RETURN true;
  END IF;
  IF v_payment.status <> 'pending' THEN RAISE EXCEPTION 'payment is not pending'; END IF;
  IF v_booking.status <> 'awaiting_payment' THEN RAISE EXCEPTION 'booking is not awaiting payment'; END IF;
  IF round(v_booking.price_dop * 100)::bigint <> p_amount_minor THEN
    RAISE EXCEPTION 'booking amount changed after checkout';
  END IF;

  UPDATE public.payments
  SET status = 'held',
      provider_ref = coalesce(p_payment_intent_id, p_session_id),
      stripe_payment_intent_id = p_payment_intent_id,
      updated_at = now(),
      held_at = now()
  WHERE id = v_payment.id;

  UPDATE public.bookings
  SET status = 'scheduled'
  WHERE id = v_booking.id AND status = 'awaiting_payment';

  IF NOT FOUND THEN RAISE EXCEPTION 'booking payment transition failed'; END IF;

  INSERT INTO public.payouts (pro_id, booking_id, amount_dop, status)
  VALUES (v_booking.pro_id, v_booking.id, v_booking.pro_payout_dop, 'pending')
  ON CONFLICT (booking_id) DO NOTHING;

  IF NOT EXISTS (
    SELECT 1 FROM public.payouts
    WHERE booking_id = v_booking.id
      AND pro_id = v_booking.pro_id
      AND amount_dop = v_booking.pro_payout_dop
  ) THEN
    RAISE EXCEPTION 'payout ledger mismatch';
  END IF;

  UPDATE public.stripe_webhook_events SET processed_at = now() WHERE event_id = p_event_id;
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.stripe_apply_checkout_failed(
  p_event_id text,
  p_event_type text,
  p_session_id text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inserted integer;
BEGIN
  INSERT INTO public.stripe_webhook_events(event_id, event_type)
  VALUES (p_event_id, p_event_type)
  ON CONFLICT (event_id) DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  IF v_inserted = 0 THEN RETURN false; END IF;

  UPDATE public.payments
  SET status = 'failed', updated_at = now()
  WHERE stripe_checkout_session_id = p_session_id
    AND provider = 'stripe'
    AND status = 'pending';

  UPDATE public.stripe_webhook_events SET processed_at = now() WHERE event_id = p_event_id;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.stripe_create_payment_attempt(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.stripe_attach_checkout_session(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.stripe_mark_payment_failed(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.stripe_apply_checkout_paid(text, text, text, text, uuid, bigint, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.stripe_apply_checkout_failed(text, text, text) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.stripe_create_payment_attempt(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.stripe_attach_checkout_session(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.stripe_mark_payment_failed(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.stripe_apply_checkout_paid(text, text, text, text, uuid, bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.stripe_apply_checkout_failed(text, text, text) TO service_role;
