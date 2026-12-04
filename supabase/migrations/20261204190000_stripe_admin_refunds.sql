-- Admin Stripe refund workflow. Source-only until migration history is reconciled.
-- Refunds are reserved before calling Stripe, then finalized from signed webhooks.

CREATE TABLE IF NOT EXISTS public.stripe_refund_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL REFERENCES public.payments(id),
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  currency text NOT NULL CHECK (currency = 'DOP'),
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 5 AND 1000),
  status text NOT NULL DEFAULT 'processing'
    CHECK (status IN ('processing', 'submitted', 'succeeded', 'failed', 'canceled')),
  stripe_refund_id text UNIQUE,
  requested_by uuid NOT NULL REFERENCES public.profiles(id),
  failure_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS stripe_refund_requests_payment_idx
  ON public.stripe_refund_requests(payment_id, created_at DESC);
CREATE INDEX IF NOT EXISTS stripe_refund_requests_status_idx
  ON public.stripe_refund_requests(status, created_at DESC);

ALTER TABLE public.stripe_refund_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.stripe_refund_requests FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.stripe_refund_requests TO service_role;

CREATE OR REPLACE FUNCTION public.admin_list_stripe_refundable_payments(p_limit integer DEFAULT 100)
RETURNS TABLE (
  payment_id uuid,
  booking_id uuid,
  booking_status booking_status,
  client_name text,
  professional_name text,
  provider text,
  payment_status payment_status,
  amount_dop numeric,
  amount_minor bigint,
  currency text,
  payment_intent_id text,
  refunded_minor bigint,
  reserved_minor bigint,
  remaining_minor bigint,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NOT (public.has_admin_permission('finance.read') OR public.has_admin_permission('finance.reconcile')) THEN
    RAISE EXCEPTION 'permission denied: finance.read';
  END IF;

  RETURN QUERY
  SELECT p.id, p.booking_id, b.status, client.full_name, professional.full_name,
         p.provider, p.status, p.amount_dop,
         COALESCE(p.amount_minor, round(p.amount_dop * 100)::bigint),
         COALESCE(p.currency, 'DOP'),
         p.stripe_payment_intent_id,
         COALESCE(refunds.refunded_minor, 0)::bigint,
         COALESCE(refunds.reserved_minor, 0)::bigint,
         GREATEST(
           COALESCE(p.amount_minor, round(p.amount_dop * 100)::bigint)
             - COALESCE(refunds.refunded_minor, 0)
             - COALESCE(refunds.reserved_minor, 0),
           0
         )::bigint,
         p.created_at
  FROM public.payments p
  JOIN public.bookings b ON b.id = p.booking_id
  JOIN public.profiles client ON client.id = b.client_id
  LEFT JOIN public.profiles professional ON professional.id = b.pro_id
  LEFT JOIN LATERAL (
    SELECT
      COALESCE(sum(r.amount_minor) FILTER (WHERE r.status = 'succeeded'), 0) AS refunded_minor,
      COALESCE(sum(r.amount_minor) FILTER (WHERE r.status IN ('processing', 'submitted')), 0) AS reserved_minor
    FROM public.stripe_refund_requests r
    WHERE r.payment_id = p.id
  ) refunds ON true
  WHERE p.provider = 'stripe'
    AND p.stripe_payment_intent_id IS NOT NULL
    AND p.status IN ('held', 'released', 'refunded')
  ORDER BY p.created_at DESC
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 100), 200));
END;
$$;

CREATE OR REPLACE FUNCTION public.stripe_request_refund(
  p_payment_id uuid,
  p_amount_minor bigint,
  p_reason text,
  p_actor_id uuid
)
RETURNS TABLE(refund_request_id uuid, payment_intent_id text, amount_minor bigint, currency text, request_status text, stripe_refund_id text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_payment public.payments%rowtype;
  v_payout public.payouts%rowtype;
  v_refunded bigint;
  v_reserved bigint;
  v_request public.stripe_refund_requests%rowtype;
BEGIN
  IF p_actor_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_actor_id AND role = 'admin') THEN
    RAISE EXCEPTION 'authorized administrator required';
  END IF;
  IF p_amount_minor IS NULL OR p_amount_minor <= 0 THEN
    RAISE EXCEPTION 'refund amount must be positive';
  END IF;
  IF length(trim(COALESCE(p_reason, ''))) NOT BETWEEN 5 AND 1000 THEN
    RAISE EXCEPTION 'a reason of 5 to 1000 characters is required';
  END IF;

  SELECT * INTO v_payment
  FROM public.payments
  WHERE id = p_payment_id AND provider = 'stripe'
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Stripe payment not found'; END IF;
  -- Reuse a recent request by the same actor before checking the current payment
  -- status. This makes client retries safe even if the webhook already finalized it.
  SELECT * INTO v_request
  FROM public.stripe_refund_requests
  WHERE payment_id = p_payment_id
    AND amount_minor = p_amount_minor
    AND reason = trim(p_reason)
    AND requested_by = p_actor_id
    AND status IN ('processing', 'submitted', 'succeeded')
    AND created_at >= now() - interval '23 hours'
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    RETURN QUERY SELECT v_request.id, v_payment.stripe_payment_intent_id, v_request.amount_minor,
                        v_request.currency, v_request.status, v_request.stripe_refund_id;
    RETURN;
  END IF;

  IF v_payment.status NOT IN ('held', 'released') THEN
    RAISE EXCEPTION 'payment is not refundable in its current state';
  END IF;
  IF v_payment.stripe_payment_intent_id IS NULL THEN
    RAISE EXCEPTION 'Stripe PaymentIntent is missing';
  END IF;

  SELECT * INTO v_payout FROM public.payouts WHERE booking_id = v_payment.booking_id FOR UPDATE;
  IF NOT FOUND OR v_payout.status <> 'pending' THEN
    RAISE EXCEPTION 'refunds require a pending professional payout; manual finance review is required';
  END IF;

  SELECT
    COALESCE(sum(amount_minor) FILTER (WHERE status = 'succeeded'), 0),
    COALESCE(sum(amount_minor) FILTER (WHERE status IN ('processing', 'submitted')), 0)
  INTO v_refunded, v_reserved
  FROM public.stripe_refund_requests
  WHERE payment_id = p_payment_id;

  IF p_amount_minor > COALESCE(v_payment.amount_minor, round(v_payment.amount_dop * 100)::bigint) - v_refunded - v_reserved THEN
    RAISE EXCEPTION 'refund exceeds the remaining refundable balance';
  END IF;

  INSERT INTO public.stripe_refund_requests(payment_id, amount_minor, currency, reason, requested_by)
  VALUES (p_payment_id, p_amount_minor, 'DOP', trim(p_reason), p_actor_id)
  RETURNING * INTO v_request;

  INSERT INTO public.admin_audit_log(actor_id, action, target_id, details)
  VALUES (
    p_actor_id, 'finance.stripe_refund_requested', p_payment_id,
    jsonb_build_object('refund_request_id', v_request.id, 'amount_minor', p_amount_minor, 'currency', 'DOP', 'reason', trim(p_reason))
  );

  RETURN QUERY SELECT v_request.id, v_payment.stripe_payment_intent_id, v_request.amount_minor, v_request.currency, v_request.status, v_request.stripe_refund_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.stripe_attach_refund(
  p_refund_request_id uuid,
  p_stripe_refund_id text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.stripe_refund_requests
  SET stripe_refund_id = p_stripe_refund_id,
      status = CASE WHEN status = 'processing' THEN 'submitted' ELSE status END,
      updated_at = now()
  WHERE id = p_refund_request_id
    AND (stripe_refund_id IS NULL OR stripe_refund_id = p_stripe_refund_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'refund request not attachable'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.stripe_fail_refund(
  p_refund_request_id uuid,
  p_failure_message text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_request_actor uuid;
  v_payment_id uuid;
  v_amount_minor bigint;
  v_currency text;
BEGIN
  UPDATE public.stripe_refund_requests
  SET status = 'failed',
      failure_message = left(COALESCE(p_failure_message, 'Stripe refund request failed'), 1000),
      updated_at = now()
  WHERE id = p_refund_request_id AND status IN ('processing', 'submitted')
  RETURNING requested_by, payment_id, amount_minor, currency
  INTO v_request_actor, v_payment_id, v_amount_minor, v_currency;

  IF FOUND THEN
    INSERT INTO public.admin_audit_log(actor_id, action, target_id, details)
    VALUES (
      v_request_actor, 'finance.stripe_refund_failed', v_payment_id,
      jsonb_build_object('refund_request_id', p_refund_request_id, 'amount_minor', v_amount_minor, 'currency', v_currency, 'failure', left(COALESCE(p_failure_message, 'Stripe refund request failed'), 500))
    );
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.stripe_apply_refund_event(
  p_event_id text,
  p_event_type text,
  p_refund_request_id uuid,
  p_stripe_refund_id text,
  p_status text,
  p_amount_minor bigint,
  p_currency text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_request public.stripe_refund_requests%rowtype;
  v_payment public.payments%rowtype;
  v_booking public.bookings%rowtype;
  v_total_refunded bigint;
  v_original_minor bigint;
  v_inserted integer;
BEGIN
  INSERT INTO public.stripe_webhook_events(event_id, event_type)
  VALUES (p_event_id, p_event_type)
  ON CONFLICT (event_id) DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  IF v_inserted = 0 THEN RETURN false; END IF;

  SELECT * INTO v_request
  FROM public.stripe_refund_requests
  WHERE id = p_refund_request_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'refund request not found'; END IF;
  IF v_request.amount_minor <> p_amount_minor OR upper(v_request.currency) <> upper(p_currency) THEN
    RAISE EXCEPTION 'Stripe refund amount or currency mismatch';
  END IF;
  IF v_request.stripe_refund_id IS NOT NULL AND v_request.stripe_refund_id <> p_stripe_refund_id THEN
    RAISE EXCEPTION 'Stripe refund id mismatch';
  END IF;

  SELECT * INTO v_payment FROM public.payments WHERE id = v_request.payment_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'payment not found'; END IF;
  SELECT * INTO v_booking FROM public.bookings WHERE id = v_payment.booking_id FOR UPDATE;

  UPDATE public.stripe_refund_requests
  SET stripe_refund_id = p_stripe_refund_id,
      status = CASE
        WHEN p_status = 'succeeded' THEN 'succeeded'
        WHEN p_status IN ('failed', 'canceled') THEN p_status
        ELSE 'submitted'
      END,
      failure_message = CASE WHEN p_status = 'failed' THEN 'Stripe reported a failed refund' ELSE failure_message END,
      updated_at = now()
  WHERE id = v_request.id;

  IF p_status IN ('succeeded', 'failed', 'canceled')
     AND v_request.status IS DISTINCT FROM CASE
       WHEN p_status = 'succeeded' THEN 'succeeded'
       WHEN p_status IN ('failed', 'canceled') THEN p_status
       ELSE 'submitted'
     END THEN
    INSERT INTO public.admin_audit_log(actor_id, action, target_id, details)
    VALUES (
      v_request.requested_by,
      CASE WHEN p_status = 'succeeded' THEN 'finance.stripe_refund_succeeded' ELSE 'finance.stripe_refund_failed' END,
      v_payment.id,
      jsonb_build_object(
        'refund_request_id', v_request.id,
        'stripe_refund_id', p_stripe_refund_id,
        'amount_minor', p_amount_minor,
        'currency', upper(p_currency),
        'status', p_status
      )
    );
  END IF;

  SELECT COALESCE(sum(amount_minor), 0)::bigint INTO v_total_refunded
  FROM public.stripe_refund_requests
  WHERE payment_id = v_payment.id AND status = 'succeeded';

  v_original_minor := COALESCE(v_payment.amount_minor, round(v_payment.amount_dop * 100)::bigint);
  IF v_total_refunded >= v_original_minor THEN
    UPDATE public.payments SET status = 'refunded', updated_at = now() WHERE id = v_payment.id;
  END IF;

  -- Keep the internal professional payable aligned with the net customer payment.
  -- A database trigger below prevents payout completion while any refund is unresolved.
  UPDATE public.payouts
  SET amount_dop = round(v_booking.pro_payout_dop * GREATEST(v_original_minor - v_total_refunded, 0)::numeric / v_original_minor, 2)
  WHERE booking_id = v_booking.id AND status = 'pending';

  UPDATE public.stripe_webhook_events SET processed_at = now() WHERE event_id = p_event_id;
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.prevent_payout_completion_during_refund()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'paid'
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status)
     AND EXISTS (
       SELECT 1 FROM public.stripe_refund_requests r
       JOIN public.payments p ON p.id = r.payment_id
       WHERE p.booking_id = NEW.booking_id
         AND r.status IN ('processing', 'submitted')
     ) THEN
    RAISE EXCEPTION 'payout cannot be completed while a refund is unresolved';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS prevent_payout_completion_during_refund ON public.payouts;
CREATE TRIGGER prevent_payout_completion_during_refund
BEFORE INSERT OR UPDATE OF status ON public.payouts
FOR EACH ROW EXECUTE FUNCTION public.prevent_payout_completion_during_refund();

REVOKE ALL ON FUNCTION public.prevent_payout_completion_during_refund() FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.admin_list_stripe_refundable_payments(integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.stripe_request_refund(uuid, bigint, text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.stripe_attach_refund(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.stripe_fail_refund(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.stripe_apply_refund_event(text, text, uuid, text, text, bigint, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_stripe_refundable_payments(integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.stripe_request_refund(uuid, bigint, text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.stripe_attach_refund(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.stripe_fail_refund(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.stripe_apply_refund_event(text, text, uuid, text, text, bigint, text) TO service_role;
