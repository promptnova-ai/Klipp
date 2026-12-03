-- Klipp support hub: user conversations, AI first line, staff inbox and auditable refunds.
-- Prepared on the feature branch only. Apply to QA after review; never deploy this migration blindly to production.

-- Payment metadata is intentionally provider-specific. Existing AZUL payments remain untouched.
ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS stripe_payment_intent_id text,
  ADD COLUMN IF NOT EXISTS stripe_charge_type text,
  ADD COLUMN IF NOT EXISTS stripe_connected_account_id text,
  ADD COLUMN IF NOT EXISTS refunded_amount_dop numeric(10,2) NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.payments'::regclass
      AND conname = 'payments_stripe_charge_type_check'
  ) THEN
    ALTER TABLE public.payments
      ADD CONSTRAINT payments_stripe_charge_type_check
      CHECK (stripe_charge_type IS NULL OR stripe_charge_type IN ('platform', 'destination', 'direct', 'separate_transfer'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.payments'::regclass
      AND conname = 'payments_refunded_amount_valid'
  ) THEN
    ALTER TABLE public.payments
      ADD CONSTRAINT payments_refunded_amount_valid
      CHECK (refunded_amount_dop >= 0 AND refunded_amount_dop <= amount_dop);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS payments_stripe_payment_intent_uidx
  ON public.payments (stripe_payment_intent_id)
  WHERE stripe_payment_intent_id IS NOT NULL;

-- This permission is deliberately sensitive and is not included in staff templates.
INSERT INTO public.staff_permissions (code, description, sensitive)
VALUES ('payments.refund', 'Ejecutar devoluciones de pagos Stripe desde soporte', true)
ON CONFLICT (code) DO UPDATE
SET description = EXCLUDED.description, sensitive = true;

CREATE TABLE IF NOT EXISTS public.support_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  requester_role text NOT NULL CHECK (requester_role IN ('client', 'pro')),
  booking_id uuid REFERENCES public.bookings(id) ON DELETE SET NULL,
  subject text NOT NULL CHECK (length(trim(subject)) BETWEEN 3 AND 120),
  category text NOT NULL DEFAULT 'general',
  status text NOT NULL DEFAULT 'bot_active'
    CHECK (status IN ('bot_active', 'waiting_staff', 'assigned', 'waiting_user', 'resolved', 'closed')),
  priority text NOT NULL DEFAULT 'normal'
    CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  source text NOT NULL DEFAULT 'in_app'
    CHECK (source IN ('in_app', 'ai', 'booking')),
  assigned_to uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  needs_human boolean NOT NULL DEFAULT false,
  ai_summary text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  last_message_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);

CREATE INDEX IF NOT EXISTS support_conversations_requester_idx
  ON public.support_conversations (requester_id, last_message_at DESC);
CREATE INDEX IF NOT EXISTS support_conversations_queue_idx
  ON public.support_conversations (status, priority, last_message_at DESC);
CREATE INDEX IF NOT EXISTS support_conversations_assignee_idx
  ON public.support_conversations (assigned_to, status, last_message_at DESC);

CREATE TABLE IF NOT EXISTS public.support_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.support_conversations(id) ON DELETE CASCADE,
  sender_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  sender_type text NOT NULL CHECK (sender_type IN ('user', 'staff', 'assistant', 'system')),
  body text NOT NULL CHECK (length(trim(body)) BETWEEN 1 AND 4000),
  is_internal boolean NOT NULL DEFAULT false,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS support_messages_conversation_idx
  ON public.support_messages (conversation_id, created_at ASC);
CREATE UNIQUE INDEX IF NOT EXISTS support_assistant_reply_once_idx
  ON public.support_messages (conversation_id, (metadata->>'reply_to_message_id'))
  WHERE sender_type = 'assistant' AND metadata ? 'reply_to_message_id';

CREATE TABLE IF NOT EXISTS public.support_articles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  title text NOT NULL,
  category text NOT NULL,
  locale text NOT NULL DEFAULT 'es-DO',
  content text NOT NULL,
  keywords text[] NOT NULL DEFAULT ARRAY[]::text[],
  active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.support_refund_operations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL REFERENCES public.payments(id),
  conversation_id uuid REFERENCES public.support_conversations(id) ON DELETE SET NULL,
  requested_by uuid NOT NULL REFERENCES public.profiles(id),
  amount_dop numeric(10,2) NOT NULL CHECK (amount_dop > 0),
  currency text NOT NULL DEFAULT 'dop' CHECK (currency = 'dop'),
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 3 AND 500),
  idempotency_key text NOT NULL UNIQUE,
  provider_refund_id text,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'succeeded', 'failed', 'rejected')),
  error_code text,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE INDEX IF NOT EXISTS support_refund_operations_payment_idx
  ON public.support_refund_operations (payment_id, created_at DESC);

ALTER TABLE public.support_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_articles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_refund_operations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS support_conversations_read_participant_or_staff ON public.support_conversations;
CREATE POLICY support_conversations_read_participant_or_staff
  ON public.support_conversations FOR SELECT TO authenticated
  USING (
    requester_id = (SELECT auth.uid())
    OR public.is_super_admin()
    OR public.has_admin_permission('support.manage')
  );

DROP POLICY IF EXISTS support_messages_read_participant_or_staff ON public.support_messages;
CREATE POLICY support_messages_read_participant_or_staff
  ON public.support_messages FOR SELECT TO authenticated
  USING (
    (NOT is_internal OR public.is_super_admin() OR public.has_admin_permission('support.manage'))
    AND EXISTS (
      SELECT 1 FROM public.support_conversations c
      WHERE c.id = support_messages.conversation_id
        AND (
          c.requester_id = (SELECT auth.uid())
          OR public.is_super_admin()
          OR public.has_admin_permission('support.manage')
        )
    )
  );

DROP POLICY IF EXISTS support_articles_read_active ON public.support_articles;
CREATE POLICY support_articles_read_active
  ON public.support_articles FOR SELECT TO authenticated
  USING (active = true);

REVOKE ALL ON public.support_conversations, public.support_messages, public.support_articles,
  public.support_refund_operations FROM anon, authenticated;
GRANT SELECT ON public.support_conversations, public.support_messages, public.support_articles TO authenticated;
REVOKE ALL ON public.support_refund_operations FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.support_refund_operations TO service_role;
GRANT SELECT, UPDATE ON public.payments TO service_role;

-- Create a conversation from an authenticated Client or PRO account.
CREATE OR REPLACE FUNCTION public.support_create_conversation(
  p_subject text,
  p_category text DEFAULT 'general',
  p_booking_id uuid DEFAULT NULL,
  p_initial_message text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_role text;
  v_conversation_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'authentication required'; END IF;

  SELECT role::text INTO v_role FROM public.profiles WHERE id = auth.uid();
  IF v_role NOT IN ('client', 'pro') THEN RAISE EXCEPTION 'only client or pro accounts can open support conversations'; END IF;
  IF NULLIF(trim(p_subject), '') IS NULL OR length(trim(p_subject)) > 120 THEN
    RAISE EXCEPTION 'subject must contain 3 to 120 characters';
  END IF;
  IF p_booking_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.bookings b
    WHERE b.id = p_booking_id AND (b.client_id = auth.uid() OR b.pro_id = auth.uid())
  ) THEN
    RAISE EXCEPTION 'booking not found or not accessible';
  END IF;

  INSERT INTO public.support_conversations (
    requester_id, requester_role, booking_id, subject, category, source
  ) VALUES (
    auth.uid(), v_role, p_booking_id, trim(p_subject),
    coalesce(nullif(trim(p_category), ''), 'general'),
    CASE WHEN p_booking_id IS NULL THEN 'ai' ELSE 'booking' END
  ) RETURNING id INTO v_conversation_id;

  IF NULLIF(trim(p_initial_message), '') IS NOT NULL THEN
    INSERT INTO public.support_messages (conversation_id, sender_id, sender_type, body)
    VALUES (v_conversation_id, auth.uid(), 'user', trim(p_initial_message));
  END IF;

  RETURN v_conversation_id;
END;
$$;

-- All user/staff messages go through this function; clients cannot impersonate staff or add internal notes.
CREATE OR REPLACE FUNCTION public.support_send_message(
  p_conversation_id uuid,
  p_body text,
  p_is_internal boolean DEFAULT false
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_conversation public.support_conversations%rowtype;
  v_is_staff boolean;
  v_sender_type text;
  v_message_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'authentication required'; END IF;
  IF NULLIF(trim(p_body), '') IS NULL OR length(trim(p_body)) > 4000 THEN
    RAISE EXCEPTION 'message must contain 1 to 4000 characters';
  END IF;

  SELECT * INTO v_conversation
  FROM public.support_conversations
  WHERE id = p_conversation_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'conversation not found'; END IF;

  v_is_staff := public.is_super_admin() OR public.has_admin_permission('support.manage');
  IF v_conversation.requester_id <> auth.uid() AND NOT v_is_staff THEN
    RAISE EXCEPTION 'conversation access denied';
  END IF;
  IF p_is_internal AND NOT v_is_staff THEN
    RAISE EXCEPTION 'only support staff can add internal notes';
  END IF;
  IF v_conversation.status = 'closed' AND NOT v_is_staff THEN
    RAISE EXCEPTION 'conversation is closed';
  END IF;

  v_sender_type := CASE WHEN v_is_staff THEN 'staff' ELSE 'user' END;
  INSERT INTO public.support_messages (
    conversation_id, sender_id, sender_type, body, is_internal
  ) VALUES (
    p_conversation_id, auth.uid(), v_sender_type, trim(p_body), coalesce(p_is_internal, false)
  ) RETURNING id INTO v_message_id;

  UPDATE public.support_conversations
  SET updated_at = now(),
      last_message_at = now(),
      status = CASE
        WHEN p_is_internal THEN status
        WHEN v_is_staff THEN 'waiting_user'
        WHEN status = 'resolved' THEN 'bot_active'
        WHEN status = 'waiting_user' AND assigned_to IS NOT NULL THEN 'assigned'
        WHEN status = 'waiting_user' THEN 'waiting_staff'
        ELSE status
      END,
      resolved_at = CASE WHEN NOT p_is_internal AND NOT v_is_staff THEN NULL ELSE resolved_at END
  WHERE id = p_conversation_id;

  RETURN v_message_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.support_escalate_conversation(p_conversation_id uuid, p_reason text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_requester uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'authentication required'; END IF;
  SELECT requester_id INTO v_requester
  FROM public.support_conversations WHERE id = p_conversation_id FOR UPDATE;
  IF NOT FOUND OR v_requester <> auth.uid() THEN RAISE EXCEPTION 'conversation access denied'; END IF;

  UPDATE public.support_conversations
  SET needs_human = true, status = 'waiting_staff',
      priority = CASE WHEN priority IN ('low', 'normal') THEN 'high' ELSE priority END,
      updated_at = now(), last_message_at = now()
  WHERE id = p_conversation_id AND status <> 'closed';

  INSERT INTO public.support_messages (conversation_id, sender_type, body, metadata)
  VALUES (
    p_conversation_id, 'system',
    'El usuario ha solicitado atención del equipo de soporte.',
    jsonb_build_object('event', 'human_handoff')
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_list_support_conversations(
  p_status text DEFAULT NULL,
  p_search text DEFAULT NULL
)
RETURNS TABLE (
  conversation_id uuid,
  requester_id uuid,
  requester_name text,
  requester_email text,
  requester_role text,
  booking_id uuid,
  subject text,
  category text,
  status text,
  priority text,
  assigned_to uuid,
  assigned_name text,
  needs_human boolean,
  created_at timestamptz,
  last_message_at timestamptz,
  latest_message text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NOT (public.is_super_admin() OR public.has_admin_permission('support.manage')) THEN
    RAISE EXCEPTION 'permission denied: support.manage';
  END IF;
  RETURN QUERY
  SELECT c.id, c.requester_id, requester.full_name, au.email::text,
         c.requester_role, c.booking_id, c.subject, c.category, c.status, c.priority,
         c.assigned_to, assignee.full_name, c.needs_human, c.created_at, c.last_message_at,
         latest.body
  FROM public.support_conversations c
  JOIN public.profiles requester ON requester.id = c.requester_id
  LEFT JOIN auth.users au ON au.id = c.requester_id
  LEFT JOIN public.profiles assignee ON assignee.id = c.assigned_to
  LEFT JOIN LATERAL (
    SELECT m.body FROM public.support_messages m
    WHERE m.conversation_id = c.id AND NOT m.is_internal
    ORDER BY m.created_at DESC LIMIT 1
  ) latest ON true
  WHERE (p_status IS NULL OR c.status = p_status)
    AND (
      p_search IS NULL OR p_search = ''
      OR requester.full_name ILIKE '%' || p_search || '%'
      OR au.email ILIKE '%' || p_search || '%'
      OR c.subject ILIKE '%' || p_search || '%'
      OR c.id::text = p_search
    )
  ORDER BY
    CASE c.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END,
    CASE c.status WHEN 'waiting_staff' THEN 0 WHEN 'assigned' THEN 1 WHEN 'bot_active' THEN 2 ELSE 3 END,
    c.last_message_at DESC
  LIMIT 200;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_assign_support_conversation(
  p_conversation_id uuid,
  p_assigned_to uuid DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NOT (public.is_super_admin() OR public.has_admin_permission('support.manage')) THEN
    RAISE EXCEPTION 'permission denied: support.manage';
  END IF;
  IF p_assigned_to IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = p_assigned_to
      AND p.role::text = 'admin'
      AND (public.is_super_admin() OR public.has_admin_permission('support.manage'))
  ) THEN
    RAISE EXCEPTION 'assignee must be an administrator with support access';
  END IF;
  UPDATE public.support_conversations
  SET assigned_to = p_assigned_to,
      status = CASE WHEN p_assigned_to IS NULL THEN 'waiting_staff' ELSE 'assigned' END,
      updated_at = now()
  WHERE id = p_conversation_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'conversation not found'; END IF;

  INSERT INTO public.admin_audit_log (actor_id, action, target_id, details)
  VALUES (
    auth.uid(), 'support.conversation_assigned', p_conversation_id,
    jsonb_build_object('assigned_to', p_assigned_to)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_update_support_conversation(
  p_conversation_id uuid,
  p_status text,
  p_priority text DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_previous text;
BEGIN
  IF NOT (public.is_super_admin() OR public.has_admin_permission('support.manage')) THEN
    RAISE EXCEPTION 'permission denied: support.manage';
  END IF;
  IF p_status NOT IN ('bot_active', 'waiting_staff', 'assigned', 'waiting_user', 'resolved', 'closed') THEN
    RAISE EXCEPTION 'invalid support status';
  END IF;
  IF p_priority IS NOT NULL AND p_priority NOT IN ('low', 'normal', 'high', 'urgent') THEN
    RAISE EXCEPTION 'invalid support priority';
  END IF;
  SELECT status INTO v_previous FROM public.support_conversations
  WHERE id = p_conversation_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'conversation not found'; END IF;

  UPDATE public.support_conversations
  SET status = p_status,
      priority = coalesce(p_priority, priority),
      resolved_at = CASE WHEN p_status = 'resolved' THEN now() ELSE NULL END,
      updated_at = now()
  WHERE id = p_conversation_id;

  INSERT INTO public.admin_audit_log (actor_id, action, target_id, details)
  VALUES (
    auth.uid(), 'support.conversation_status_changed', p_conversation_id,
    jsonb_build_object('from', v_previous, 'to', p_status, 'priority', p_priority)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_list_support_payments(p_conversation_id uuid)
RETURNS TABLE (
  payment_id uuid,
  provider text,
  amount_dop numeric,
  refunded_amount_dop numeric,
  status text,
  currency text,
  refund_supported boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NOT (public.is_super_admin() OR public.has_admin_permission('support.manage')) THEN
    RAISE EXCEPTION 'permission denied: support.manage';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.support_conversations WHERE id = p_conversation_id) THEN
    RAISE EXCEPTION 'conversation not found';
  END IF;
  RETURN QUERY
  SELECT p.id, p.provider, p.amount_dop, p.refunded_amount_dop, p.status::text,
         'dop'::text,
         (p.provider = 'stripe' AND p.stripe_payment_intent_id IS NOT NULL
          AND p.stripe_charge_type IN ('platform', 'destination', 'direct')
          AND p.status::text IN ('held', 'released'))
  FROM public.payments p
  JOIN public.support_conversations c ON c.booking_id = p.booking_id
  WHERE c.id = p_conversation_id
  ORDER BY p.created_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_prepare_support_refund(
  p_payment_id uuid,
  p_conversation_id uuid,
  p_amount_dop numeric,
  p_reason text,
  p_idempotency_key text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_payment public.payments%rowtype;
  v_operation_id uuid;
  v_existing public.support_refund_operations%rowtype;
  v_remaining numeric(10,2);
BEGIN
  IF NOT (public.is_super_admin() OR public.has_admin_permission('payments.refund')) THEN
    RAISE EXCEPTION 'permission denied: payments.refund';
  END IF;
  IF p_amount_dop IS NULL OR p_amount_dop <= 0
     OR NULLIF(trim(p_reason), '') IS NULL
     OR length(trim(p_reason)) > 500
     OR NULLIF(trim(p_idempotency_key), '') IS NULL
     OR length(trim(p_idempotency_key)) > 180 THEN
    RAISE EXCEPTION 'invalid refund amount, reason or idempotency key';
  END IF;

  SELECT * INTO v_payment FROM public.payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'payment not found'; END IF;
  IF v_payment.provider <> 'stripe' OR v_payment.stripe_payment_intent_id IS NULL THEN
    RAISE EXCEPTION 'this payment provider is not connected to automatic Stripe refunds';
  END IF;
  IF v_payment.stripe_charge_type NOT IN ('platform', 'destination', 'direct') THEN
    RAISE EXCEPTION 'unsupported Stripe charge model for automatic refund';
  END IF;
  IF v_payment.status::text NOT IN ('held', 'released') THEN
    RAISE EXCEPTION 'payment is not in a refundable state';
  END IF;
  IF p_conversation_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.support_conversations c
    WHERE c.id = p_conversation_id AND c.booking_id = v_payment.booking_id
  ) THEN
    RAISE EXCEPTION 'payment does not belong to this support conversation';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.support_refund_operations r
    WHERE r.payment_id = p_payment_id AND r.status IN ('pending', 'processing')
  ) THEN
    RAISE EXCEPTION 'a refund for this payment is already pending';
  END IF;

  v_remaining := v_payment.amount_dop - v_payment.refunded_amount_dop;
  IF p_amount_dop > v_remaining THEN
    RAISE EXCEPTION 'refund amount exceeds the remaining refundable balance';
  END IF;

  SELECT * INTO v_existing FROM public.support_refund_operations
  WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    IF v_existing.payment_id <> p_payment_id OR v_existing.amount_dop <> p_amount_dop THEN
      RAISE EXCEPTION 'idempotency key was already used for a different refund';
    END IF;
    RETURN v_existing.id;
  END IF;

  INSERT INTO public.support_refund_operations (
    payment_id, conversation_id, requested_by, amount_dop, reason, idempotency_key
  ) VALUES (
    p_payment_id, p_conversation_id, auth.uid(), p_amount_dop, trim(p_reason), trim(p_idempotency_key)
  ) RETURNING id INTO v_operation_id;

  INSERT INTO public.admin_audit_log (actor_id, action, target_id, details)
  VALUES (
    auth.uid(), 'payment.refund_requested', p_payment_id,
    jsonb_build_object(
      'refund_operation_id', v_operation_id,
      'amount_dop', p_amount_dop,
      'conversation_id', p_conversation_id
    )
  );
  RETURN v_operation_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.notify_klipp_support_staff_reply()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_conversation public.support_conversations%rowtype;
BEGIN
  IF NEW.sender_type <> 'staff' OR NEW.is_internal THEN RETURN NEW; END IF;
  SELECT * INTO v_conversation FROM public.support_conversations WHERE id = NEW.conversation_id;
  IF NOT FOUND THEN RETURN NEW; END IF;

  PERFORM public.create_klipp_notification(
    v_conversation.requester_id,
    v_conversation.booking_id,
    'support_message',
    'Respuesta del equipo de Klipp',
    left(NEW.body, 180),
    jsonb_build_object('conversationId', NEW.conversation_id, 'messageId', NEW.id, 'target', 'support'),
    'support:' || NEW.id::text,
    'booking_updates'
  );
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.support_create_conversation(text, text, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.support_send_message(uuid, text, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.support_escalate_conversation(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_list_support_conversations(text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_assign_support_conversation(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_update_support_conversation(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_list_support_payments(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_prepare_support_refund(uuid, uuid, numeric, text, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.support_create_conversation(text, text, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.support_send_message(uuid, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.support_escalate_conversation(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_support_conversations(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_assign_support_conversation(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_support_conversation(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_support_payments(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_prepare_support_refund(uuid, uuid, numeric, text, text) TO authenticated;


-- Finalization is an atomic service-role-only step. Replays cannot increment refunded_amount twice.
CREATE OR REPLACE FUNCTION public.support_finalize_refund(
  p_operation_id uuid,
  p_provider_refund_id text,
  p_succeeded boolean,
  p_error_code text DEFAULT NULL,
  p_error_message text DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $
DECLARE
  v_operation public.support_refund_operations%rowtype;
  v_payment public.payments%rowtype;
  v_new_refunded numeric(10,2);
BEGIN
  SELECT * INTO v_operation
  FROM public.support_refund_operations
  WHERE id = p_operation_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'refund operation not found'; END IF;
  IF v_operation.status = 'succeeded' THEN RETURN; END IF;

  IF NOT p_succeeded THEN
    UPDATE public.support_refund_operations
    SET status = 'failed',
        error_code = left(coalesce(p_error_code, 'provider_error'), 80),
        error_message = left(coalesce(p_error_message, 'Stripe could not complete the refund'), 500),
        updated_at = now()
    WHERE id = p_operation_id;
    RETURN;
  END IF;

  IF NULLIF(trim(p_provider_refund_id), '') IS NULL THEN
    RAISE EXCEPTION 'provider refund id is required';
  END IF;

  SELECT * INTO v_payment FROM public.payments
  WHERE id = v_operation.payment_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'payment not found'; END IF;

  v_new_refunded := v_payment.refunded_amount_dop + v_operation.amount_dop;
  IF v_new_refunded > v_payment.amount_dop THEN
    RAISE EXCEPTION 'refund would exceed the original payment amount';
  END IF;

  UPDATE public.payments
  SET refunded_amount_dop = v_new_refunded,
      status = CASE WHEN v_new_refunded >= amount_dop THEN 'refunded'::payment_status ELSE status END,
      updated_at = now()
  WHERE id = v_payment.id;

  UPDATE public.support_refund_operations
  SET status = 'succeeded',
      provider_refund_id = p_provider_refund_id,
      error_code = NULL,
      error_message = NULL,
      updated_at = now(),
      completed_at = now()
  WHERE id = p_operation_id;

  INSERT INTO public.admin_audit_log (actor_id, action, target_id, details)
  VALUES (
    v_operation.requested_by, 'payment.refund_succeeded', v_payment.id,
    jsonb_build_object(
      'refund_operation_id', p_operation_id,
      'provider_refund_id', p_provider_refund_id,
      'amount_dop', v_operation.amount_dop
    )
  );

  IF v_operation.conversation_id IS NOT NULL THEN
    INSERT INTO public.support_messages (
      conversation_id, sender_type, body, metadata
    ) VALUES (
      v_operation.conversation_id, 'system',
      'El reembolso se ha procesado correctamente.',
      jsonb_build_object('event', 'refund_succeeded', 'amount_dop', v_operation.amount_dop)
    );
  END IF;
END;
$;

REVOKE ALL ON FUNCTION public.support_finalize_refund(uuid, text, boolean, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.support_finalize_refund(uuid, text, boolean, text, text)
  TO service_role;

GRANT SELECT, INSERT, UPDATE ON public.support_conversations, public.support_messages
  TO service_role;
GRANT SELECT ON public.support_articles TO service_role;

DROP TRIGGER IF EXISTS support_staff_reply_notification ON public.support_messages;
CREATE TRIGGER support_staff_reply_notification
  AFTER INSERT ON public.support_messages
  FOR EACH ROW EXECUTE FUNCTION public.notify_klipp_support_staff_reply();
REVOKE ALL ON FUNCTION public.notify_klipp_support_staff_reply() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.support_conversations;
EXCEPTION WHEN duplicate_object THEN NULL;
WHEN undefined_object THEN NULL;
END $$;
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.support_messages;
EXCEPTION WHEN duplicate_object THEN NULL;
WHEN undefined_object THEN NULL;
END $$;

GRANT SELECT ON public.support_conversations, public.support_messages, public.support_articles TO authenticated;
GRANT SELECT ON public.support_refund_operations TO service_role;

INSERT INTO public.support_articles (slug, title, category, content, keywords)
VALUES
('crear-reserva', 'Cómo solicitar un servicio', 'reservas',
 'En Klipp, el cliente entra en Inicio, elige una categoría y un servicio, selecciona dirección, fecha y hora disponibles, revisa el resumen y confirma la solicitud. El profesional debe aceptar y el cliente completa el pago cuando la reserva lo indique. Consulta Mis reservas para ver el estado.',
 ARRAY['reserva','reservar','solicitar','servicio','fecha','hora','dirección','booking']),
('seguir-reserva', 'Dónde consultar una reserva', 'reservas',
 'Abre la pestaña Reservas para ver tus servicios y su estado. Cuando el profesional esté en camino, puedes abrir el seguimiento en vivo y usar el chat de esa reserva.',
 ARRAY['seguimiento','estado','ubicación','en camino','reserva','tracking']),
('chat-profesional', 'Cómo contactar con el profesional', 'reservas',
 'El chat de una reserva aparece dentro del detalle cuando el profesional está en camino. Para otras consultas o problemas, abre el Centro de ayuda y escribe al asistente o solicita atención humana.',
 ARRAY['chat','profesional','contactar','mensaje']),
('pagos', 'Consultas sobre pagos', 'pagos',
 'Los pagos de Klipp se gestionan mediante el proveedor que aparece en la operación. No compartas números completos de tarjeta, contraseñas ni códigos de seguridad por chat. Las dudas sobre cargos, pagos retenidos o devoluciones se derivan al equipo para verificar la operación antes de actuar.',
 ARRAY['pago','pagos','cargo','tarjeta','retenido','devolución','devolver','reembolso']),
('perfil-cliente', 'Gestionar la cuenta', 'cuenta',
 'Desde Mi cuenta puedes consultar los datos básicos y cerrar sesión. Mantén actualizada la información de contacto y no compartas credenciales con otras personas.',
 ARRAY['cuenta','perfil','datos','teléfono','contraseña','acceso']),
('herramientas-pro', 'Herramientas para profesionales', 'profesionales',
 'En Mi perfil puedes mantener actualizados tus datos profesionales, disponibilidad, área de trabajo, servicios y verificación. Revisa los materiales requeridos antes de aceptar una solicitud.',
 ARRAY['profesional','pro','perfil','disponibilidad','herramientas','verificación']),
('notificaciones', 'Notificaciones de Klipp', 'cuenta',
 'Consulta la pestaña Avisos para revisar actualizaciones de reservas y mensajes. Comprueba los permisos de notificaciones del dispositivo si no recibes avisos push.',
 ARRAY['notificación','avisos','push','alertas']),
('problemas-app', 'Problemas con la aplicación', 'tecnica',
 'Comprueba tu conexión, actualiza Klipp y vuelve a abrir la aplicación. Si el problema continúa, envía una consulta desde el Centro de ayuda indicando qué estabas haciendo y, si aplica, el identificador de la reserva. No incluyas contraseñas ni datos bancarios.',
 ARRAY['error','no funciona','fallo','problema','carga','aplicación','app'])
ON CONFLICT (slug) DO UPDATE
SET title = EXCLUDED.title,
    category = EXCLUDED.category,
    content = EXCLUDED.content,
    keywords = EXCLUDED.keywords,
    active = true,
    updated_at = now();
