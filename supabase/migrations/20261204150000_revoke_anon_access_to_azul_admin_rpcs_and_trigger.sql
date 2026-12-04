-- Remove unnecessary API execution grants from AZUL reconciliation admin RPCs
-- and a trigger-only function. Authenticated administrators retain their RPC access.
-- This migration is safe to apply across environments where these routines may not
-- exist yet; each privilege change is guarded by an exact function signature.

DO $migration$
BEGIN
  IF to_regprocedure('public.admin_list_azul_reconciliation()') IS NOT NULL THEN
    EXECUTE 'REVOKE EXECUTE ON FUNCTION public.admin_list_azul_reconciliation() FROM PUBLIC, anon';
  END IF;

  IF to_regprocedure(
    'public.admin_resolve_azul_reconciliation(uuid,text,text,text,numeric,text)'
  ) IS NOT NULL THEN
    EXECUTE 'REVOKE EXECUTE ON FUNCTION public.admin_resolve_azul_reconciliation(uuid,text,text,text,numeric,text) FROM PUBLIC, anon';
  END IF;

  IF to_regprocedure('public.mark_azul_void_required_on_booking_end()') IS NOT NULL THEN
    EXECUTE 'REVOKE EXECUTE ON FUNCTION public.mark_azul_void_required_on_booking_end() FROM PUBLIC, anon, authenticated';
  END IF;
END
$migration$;

-- Post-migration invariant:
-- * The two admin RPCs remain executable by authenticated users, subject to their
--   internal finance.read / finance.reconcile permission checks.
-- * anon and PUBLIC cannot invoke either admin RPC.
-- * The trigger-only routine is not exposed to anon or authenticated API roles.
