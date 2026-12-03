-- Support notifications for both customer roles and staff replies.
-- Keeps notification bodies generic; ticket message contents are never sent in push previews.

CREATE OR REPLACE FUNCTION public.notify_platform_owner_support_case()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner_id uuid;
  v_role_label text;
BEGIN
  SELECT owner_user_id INTO v_owner_id
  FROM public.platform_owner
  WHERE singleton = true;
  IF v_owner_id IS NULL THEN RETURN NEW; END IF;

  v_role_label := CASE WHEN NEW.requester_role = 'pro' THEN 'profesional' ELSE 'cliente' END;
  PERFORM public.create_klipp_notification(
    v_owner_id,
    NEW.booking_id,
    'support_case',
    'Nueva consulta en Klipp',
    'Un ' || v_role_label || ' ha abierto una consulta en el Centro de ayuda.',
    jsonb_build_object('target','admin-support','conversationId',NEW.id,'conversation_id',NEW.id),
    'support-case:' || NEW.id::text,
    'booking_updates'
  );
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.notify_platform_owner_support_message()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner_id uuid;
  v_case public.support_conversations%rowtype;
BEGIN
  IF NEW.sender_type NOT IN ('client','pro') THEN RETURN NEW; END IF;

  SELECT * INTO v_case
  FROM public.support_conversations
  WHERE id = NEW.conversation_id;
  IF NOT FOUND OR (v_case.status <> 'in_review' AND NOT v_case.handoff_requested) THEN
    RETURN NEW;
  END IF;

  SELECT owner_user_id INTO v_owner_id
  FROM public.platform_owner
  WHERE singleton = true;
  IF v_owner_id IS NULL THEN RETURN NEW; END IF;

  PERFORM public.create_klipp_notification(
    v_owner_id,
    v_case.booking_id,
    'support_message',
    'Nuevo mensaje en una consulta',
    'Un usuario ha añadido información a un caso que requiere atención.',
    jsonb_build_object('target','admin-support','conversationId',NEW.conversation_id,'conversation_id',NEW.conversation_id),
    'support-message:' || NEW.id::text,
    'booking_updates'
  );
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.notify_klipp_support_user_reply()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_case public.support_conversations%rowtype;
BEGIN
  IF NEW.sender_type <> 'admin' OR NEW.is_internal THEN RETURN NEW; END IF;

  SELECT * INTO v_case
  FROM public.support_conversations
  WHERE id = NEW.conversation_id;
  IF NOT FOUND THEN RETURN NEW; END IF;

  PERFORM public.create_klipp_notification(
    v_case.requester_id,
    v_case.booking_id,
    'support_message',
    'Respuesta del equipo de Klipp',
    'El equipo de Klipp ha respondido a tu consulta. Abre el Centro de ayuda para continuar.',
    jsonb_build_object('target','support','conversationId',NEW.conversation_id,'conversation_id',NEW.conversation_id),
    'support-reply:' || NEW.id::text,
    'booking_updates'
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS support_user_reply_notification ON public.support_messages;
CREATE TRIGGER support_user_reply_notification
  AFTER INSERT ON public.support_messages
  FOR EACH ROW EXECUTE FUNCTION public.notify_klipp_support_user_reply();

REVOKE ALL ON FUNCTION public.notify_platform_owner_support_case() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notify_platform_owner_support_message() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notify_klipp_support_user_reply() FROM PUBLIC, anon, authenticated;
