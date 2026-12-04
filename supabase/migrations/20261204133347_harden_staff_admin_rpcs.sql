CREATE OR REPLACE FUNCTION public.admin_list_accounts()
RETURNS TABLE (
  user_id uuid,
  email text,
  email_verified boolean,
  full_name text,
  phone text,
  role public.user_role,
  created_at timestamptz,
  verification_status public.verification_status,
  id_document_path text,
  verification_note text,
  verification_reviewed_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $function$
BEGIN
  IF NOT (
    public.has_admin_permission('accounts.read')
    OR public.has_admin_permission('verification.review')
  ) THEN
    RAISE EXCEPTION 'permission denied: accounts.read or verification.review';
  END IF;

  RETURN QUERY
  SELECT
    p.id,
    u.email::text,
    u.email_confirmed_at IS NOT NULL,
    p.full_name,
    p.phone,
    p.role,
    p.created_at,
    CASE
      WHEN public.has_admin_permission('verification.review') THEN pp.verification_status
      ELSE NULL
    END,
    CASE
      WHEN public.has_admin_permission('verification.review') THEN pp.id_document_path
      ELSE NULL
    END,
    CASE
      WHEN public.has_admin_permission('verification.review') THEN pp.verification_note
      ELSE NULL
    END,
    CASE
      WHEN public.has_admin_permission('verification.review') THEN pp.verification_reviewed_at
      ELSE NULL
    END
  FROM public.profiles p
  JOIN auth.users u ON u.id = p.id
  LEFT JOIN public.pro_profiles pp ON pp.user_id = p.id
  WHERE public.has_admin_permission('accounts.read')
     OR p.role::text = 'pro'
  ORDER BY p.created_at DESC;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_set_user_role(
  p_user_id uuid,
  p_role public.user_role
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  target_role public.user_role;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'admin access required';
  END IF;

  IF p_user_id IS NULL OR p_role IS NULL THEN
    RAISE EXCEPTION 'user and role are required';
  END IF;

  IF p_user_id = auth.uid() THEN
    RAISE EXCEPTION 'you cannot change your own role';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.platform_owner
    WHERE singleton = true
      AND owner_user_id = p_user_id
  ) THEN
    RAISE EXCEPTION 'the platform owner account is protected';
  END IF;

  SELECT role
  INTO target_role
  FROM public.profiles
  WHERE id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'account not found';
  END IF;

  IF p_role::text = 'admin' OR target_role::text = 'admin' THEN
    IF NOT public.is_super_admin() THEN
      RAISE EXCEPTION 'only the platform owner can grant or revoke administrator access';
    END IF;
  ELSIF NOT public.has_admin_permission('accounts.manage_clients') THEN
    RAISE EXCEPTION 'permission denied: accounts.manage_clients';
  END IF;

  IF p_role::text = 'pro' THEN
    INSERT INTO public.pro_profiles (user_id)
    VALUES (p_user_id)
    ON CONFLICT (user_id) DO NOTHING;
  END IF;

  UPDATE public.profiles
  SET role = p_role
  WHERE id = p_user_id;

  IF p_role::text = 'admin' THEN
    INSERT INTO public.staff_role_assignments (user_id, template_key, assigned_by, assigned_at)
    VALUES (p_user_id, 'custom', auth.uid(), now())
    ON CONFLICT (user_id) DO NOTHING;
  ELSIF target_role::text = 'admin' THEN
    DELETE FROM public.staff_permission_overrides
    WHERE user_id = p_user_id;
    DELETE FROM public.staff_role_assignments
    WHERE user_id = p_user_id;
  END IF;

  INSERT INTO public.admin_audit_log (actor_id, action, target_id, details)
  VALUES (
    auth.uid(),
    'account.role_changed',
    p_user_id,
    jsonb_build_object('role', p_role::text, 'previous_role', target_role::text)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_list_accounts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_accounts() TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_set_user_role(uuid, public.user_role) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_user_role(uuid, public.user_role) TO authenticated, service_role;
