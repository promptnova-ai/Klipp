-- Stripe Checkout foundation for the production booking lifecycle.
-- This migration targets the production state machine: requested -> awaiting_payment
-- after a professional accepts -> scheduled only after a verified Stripe payment.

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS currency_code text NOT NULL DEFAULT 'DOP',
  ADD COLUMN IF NOT EXISTS idempotency_key text,
  ADD COLUMN IF NOT EXISTS checkout_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS provider_amount_dop numeric(10,2),
  ADD COLUMN IF NOT EXISTS refund_required_at timestamptz,
  ADD COLUMN IF NOT EXISTS refund_reason text;

CREATE UNIQUE INDEX IF NOT EXISTS payments_provider_idempotency_key_uidx
  ON public.payments(provider, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS payments_stripe_provider_ref_uidx
  ON public.payments(provider_ref)
  WHERE provider = 'stripe' AND provider_ref IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.stripe_webhook_events (
  event_id text PRIMARY KEY,
  event_type text NOT NULL,
  payment_intent_id text,
  processing_status text NOT NULL DEFAULT 'received'
    CHECK (processing_status IN ('received', 'processed')),
  received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  processed_at timestamptz,
  last_error text
);

ALTER TABLE public.stripe_webhook_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.stripe_webhook_events FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.stripe_webhook_events TO service_role;

CREATE OR REPLACE FUNCTION public.create_stripe_payment_attempt(p_booking_id uuid)
RETURNS TABLE(payment_id uuid, amount_dop numeric, currency_code text, checkout_expires_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_booking public.bookings%rowtype;
  v_payment public.payments%rowtype;
  v_expiry timestamptz;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;
  IF p_booking_id IS NULL THEN
    RAISE EXCEPTION 'booking id is required';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtext('klipp_stripe_payment'),
    hashtext(p_booking_id::text)
  );

  SELECT * INTO v_booking
  FROM public.bookings
  WHERE id = p_booking_id
    AND client_id = auth.uid()
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'booking not found';
  END IF;
  IF v_booking.status <> 'awaiting_payment'
     OR v_booking.pro_id IS NULL
     OR v_booking.accepted_at IS NULL
     OR NOT EXISTS (
       SELECT 1
       FROM public.booking_requests br
       WHERE br.booking_id = v_booking.id
         AND br.pro_id = v_booking.pro_id
         AND br.status = 'accepted'
     ) THEN
    RAISE EXCEPTION 'booking is not ready for payment or has no accepted professional';
  END IF;
  IF v_booking.price_dop IS NULL OR v_booking.price_dop <= 0 THEN
    RAISE EXCEPTION 'booking price is invalid';
  END IF;

  v_expiry := clock_timestamp() + interval '31 minutes';

  SELECT * INTO v_payment
  FROM public.payments
  WHERE booking_id = p_booking_id
    AND status = 'pending'
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    IF v_payment.provider <> 'stripe' THEN
      RAISE EXCEPTION 'booking has an active payment with another provider';
    END IF;
    IF v_payment.amount_dop IS DISTINCT FROM v_booking.price_dop
       OR v_payment.currency_code IS DISTINCT FROM 'DOP' THEN
      UPDATE public.payments
      SET status = 'failed',
          response_code = 'booking_price_changed',
          response_message = 'Booking price or currency changed after payment attempt creation',
          updated_at = clock_timestamp()
      WHERE id = v_payment.id;
    ELSIF v_payment.checkout_expires_at IS NOT NULL
       AND v_payment.checkout_expires_at > clock_timestamp() THEN
      RETURN QUERY SELECT v_payment.id, v_payment.amount_dop,
        v_payment.currency_code, v_payment.checkout_expires_at;
      RETURN;
    ELSE
      UPDATE public.payments
      SET status = 'failed',
          response_code = 'checkout_expired',
          response_message = 'Stripe Checkout attempt expired before payment confirmation',
          updated_at = clock_timestamp()
      WHERE id = v_payment.id;
    END IF;
  END IF;

  SELECT * INTO v_payment
  FROM public.payments
  WHERE booking_id = p_booking_id
    AND status IN ('held', 'released')
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;
  IF FOUND THEN
    RAISE EXCEPTION 'booking already has a captured payment; contact support';
  END IF;

  INSERT INTO public.payments (
    booking_id,
    provider,
    amount_dop,
    status,
    currency_code,
    idempotency_key,
    checkout_expires_at,
    updated_at
  )
  VALUES (
    p_booking_id,
    'stripe',
    v_booking.price_dop,
    'pending',
    'DOP',
    'klipp-stripe-' || gen_random_uuid()::text,
    v_expiry,
    clock_timestamp()
  )
  RETURNING * INTO v_payment;

  RETURN QUERY SELECT v_payment.id, v_payment.amount_dop,
    v_payment.currency_code, v_payment.checkout_expires_at;
END;
$function$;

REVOKE ALL ON FUNCTION public.create_stripe_payment_attempt(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_stripe_payment_attempt(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.attach_stripe_payment_intent(
  p_payment_id uuid,
  p_payment_intent_id text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_payment public.payments%rowtype;
BEGIN
  IF p_payment_id IS NULL
     OR p_payment_intent_id IS NULL
     OR p_payment_intent_id !~ '^pi_[A-Za-z0-9]+$' THEN
    RAISE EXCEPTION 'invalid Stripe payment intent reference';
  END IF;

  SELECT * INTO v_payment
  FROM public.payments
  WHERE id = p_payment_id
    AND provider = 'stripe'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Stripe payment attempt not found';
  END IF;
  IF v_payment.status NOT IN ('pending', 'held', 'failed', 'refunded') THEN
    RAISE EXCEPTION 'Stripe payment attempt cannot be linked in its current state';
  END IF;
  IF v_payment.provider_ref IS NOT NULL
     AND v_payment.provider_ref <> p_payment_intent_id THEN
    RAISE EXCEPTION 'payment attempt already has a different Stripe intent';
  END IF;

  UPDATE public.payments
  SET provider_ref = p_payment_intent_id,
      updated_at = clock_timestamp()
  WHERE id = p_payment_id;

  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.attach_stripe_payment_intent(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.attach_stripe_payment_intent(uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.process_stripe_webhook_event(
  p_event_id text,
  p_event_type text,
  p_payment_intent_id text,
  p_amount_received_minor bigint DEFAULT NULL,
  p_currency text DEFAULT NULL,
  p_failure_message text DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_event public.stripe_webhook_events%rowtype;
  v_payment public.payments%rowtype;
  v_booking public.bookings%rowtype;
  v_expected_minor bigint;
  v_refund_reason text;
BEGIN
  IF p_event_id IS NULL OR p_event_id !~ '^evt_[A-Za-z0-9]+$'
     OR p_event_type NOT IN ('payment_intent.succeeded', 'payment_intent.payment_failed')
     OR p_payment_intent_id IS NULL
     OR p_payment_intent_id !~ '^pi_[A-Za-z0-9]+$' THEN
    RAISE EXCEPTION 'invalid Stripe webhook event';
  END IF;

  INSERT INTO public.stripe_webhook_events(event_id, event_type, payment_intent_id)
  VALUES (p_event_id, p_event_type, p_payment_intent_id)
  ON CONFLICT (event_id) DO NOTHING;

  SELECT * INTO v_event
  FROM public.stripe_webhook_events
  WHERE event_id = p_event_id
  FOR UPDATE;

  IF v_event.event_type IS DISTINCT FROM p_event_type
     OR v_event.payment_intent_id IS DISTINCT FROM p_payment_intent_id THEN
    RAISE EXCEPTION 'Stripe event id does not match stored event';
  END IF;
  IF v_event.processing_status = 'processed' THEN
    RETURN 'already_processed';
  END IF;

  SELECT * INTO v_payment
  FROM public.payments
  WHERE provider = 'stripe'
    AND provider_ref = p_payment_intent_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Stripe PaymentIntent is not linked to a Klipp payment';
  END IF;

  SELECT * INTO v_booking
  FROM public.bookings
  WHERE id = v_payment.booking_id
  FOR UPDATE;

  IF p_event_type = 'payment_intent.payment_failed' THEN
    IF v_payment.status = 'pending' THEN
      UPDATE public.payments
      SET status = CASE
            WHEN checkout_expires_at > clock_timestamp()
             AND v_booking.status = 'awaiting_payment'
            THEN 'pending'::public.payment_status
            ELSE 'failed'::public.payment_status
          END,
          response_code = 'payment_failed',
          response_message = left(coalesce(p_failure_message, 'Stripe payment attempt failed'), 500),
          updated_at = clock_timestamp()
      WHERE id = v_payment.id;
    END IF;

    UPDATE public.stripe_webhook_events
    SET processing_status = 'processed',
        processed_at = clock_timestamp(),
        last_error = NULL
    WHERE event_id = p_event_id;
    RETURN 'payment_attempt_failed';
  END IF;

  IF p_amount_received_minor IS NULL OR p_amount_received_minor <= 0 THEN
    RAISE EXCEPTION 'Stripe success event has an invalid received amount';
  END IF;

  v_expected_minor := round(v_payment.amount_dop * 100)::bigint;

  IF v_payment.status = 'refunded' THEN
    UPDATE public.stripe_webhook_events
    SET processing_status = 'processed',
        processed_at = clock_timestamp(),
        last_error = NULL
    WHERE event_id = p_event_id;
    RETURN 'payment_already_refunded';
  END IF;

  IF v_payment.status IN ('held', 'released') THEN
    IF v_payment.provider_amount_dop = p_amount_received_minor::numeric / 100
       AND lower(coalesce(p_currency, '')) = 'dop' THEN
      UPDATE public.stripe_webhook_events
      SET processing_status = 'processed',
          processed_at = clock_timestamp(),
          last_error = NULL
      WHERE event_id = p_event_id;
      RETURN CASE WHEN v_payment.refund_required_at IS NULL
        THEN 'payment_already_confirmed'
        ELSE 'refund_required'
      END;
    END IF;
    RAISE EXCEPTION 'Stripe payment is already finalized with a different result';
  END IF;

  IF v_payment.status = 'failed' THEN
    v_refund_reason := 'Stripe captured funds after Klipp closed the payment attempt';
  ELSIF p_amount_received_minor <> v_expected_minor THEN
    v_refund_reason := 'Stripe captured an amount different from the accepted booking price';
  ELSIF lower(coalesce(p_currency, '')) <> 'dop' THEN
    v_refund_reason := 'Stripe payment currency does not match the DOP booking';
  ELSIF v_payment.checkout_expires_at IS NULL
     OR v_payment.checkout_expires_at <= clock_timestamp() THEN
    v_refund_reason := 'Stripe payment arrived after the checkout attempt expired';
  ELSIF v_booking.status <> 'awaiting_payment' OR v_booking.pro_id IS NULL THEN
    v_refund_reason := 'Booking is no longer awaiting payment from an accepted professional';
  END IF;

  UPDATE public.payments
  SET status = 'held',
      held_at = coalesce(held_at, clock_timestamp()),
      provider_amount_dop = p_amount_received_minor::numeric / 100,
      response_code = CASE WHEN v_refund_reason IS NULL THEN 'succeeded' ELSE 'refund_required' END,
      response_message = CASE
        WHEN v_refund_reason IS NULL THEN 'Stripe payment confirmed by signed webhook'
        ELSE 'Stripe payment received; manual refund reconciliation required'
      END,
      refund_required_at = CASE WHEN v_refund_reason IS NULL THEN NULL ELSE clock_timestamp() END,
      refund_reason = v_refund_reason,
      updated_at = clock_timestamp()
  WHERE id = v_payment.id;

  IF v_refund_reason IS NULL THEN
    UPDATE public.bookings
    SET status = 'scheduled'
    WHERE id = v_booking.id
      AND status = 'awaiting_payment';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'booking could not be scheduled after Stripe payment';
    END IF;
  ELSE
    UPDATE public.bookings
    SET status = CASE
      WHEN status = 'awaiting_payment' THEN 'expired'::public.booking_status
      WHEN status = 'scheduled' THEN 'disputed'::public.booking_status
      ELSE status
    END
    WHERE id = v_booking.id
      AND status IN ('awaiting_payment', 'scheduled');
  END IF;

  UPDATE public.stripe_webhook_events
  SET processing_status = 'processed',
      processed_at = clock_timestamp(),
      last_error = NULL
  WHERE event_id = p_event_id;

  RETURN CASE WHEN v_refund_reason IS NULL THEN 'payment_confirmed' ELSE 'refund_required' END;
END;
$function$;

REVOKE ALL ON FUNCTION public.process_stripe_webhook_event(text, text, text, bigint, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_stripe_webhook_event(text, text, text, bigint, text, text)
  TO service_role;
