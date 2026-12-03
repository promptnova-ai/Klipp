-- Make withdrawal requests safely idempotent even after the first request
-- has reserved the available balance. Expose finalization only to service_role.

create or replace function private.request_pro_wallet_withdrawal(
  p_amount_dop numeric,
  p_idempotency_key text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $wallet_request_impl$
declare
  v_pro_id uuid := auth.uid();
  v_minimum numeric(12,2);
  v_enabled boolean;
  v_balance numeric(12,2);
  v_withdrawal_id uuid;
  v_existing_pro_id uuid;
  v_existing_amount numeric(12,2);
  v_provider text;
  v_beneficiary_ref text;
  v_key text := coalesce(nullif(trim(p_idempotency_key), ''), gen_random_uuid()::text);
begin
  if v_pro_id is null then raise exception 'not authenticated'; end if;
  if p_amount_dop is null or p_amount_dop <= 0 then raise exception 'invalid withdrawal amount'; end if;
  if length(v_key) > 128 then raise exception 'invalid idempotency key'; end if;

  select id, pro_id, amount_dop
  into v_withdrawal_id, v_existing_pro_id, v_existing_amount
  from public.pro_wallet_withdrawals
  where idempotency_key = v_key;

  if found then
    if v_existing_pro_id = v_pro_id and v_existing_amount = p_amount_dop then
      return v_withdrawal_id;
    end if;
    raise exception 'idempotency key already used';
  end if;

  select minimum_withdrawal_dop, withdrawals_enabled
  into v_minimum, v_enabled
  from public.pro_wallet_config
  where id = 1;

  if not coalesce(v_enabled, false) then
    raise exception 'withdrawals are not enabled yet';
  end if;

  select provider, beneficiary_ref
  into v_provider, v_beneficiary_ref
  from public.pro_payout_accounts
  where pro_id = v_pro_id
    and provider is not null
    and beneficiary_ref is not null
    and verified_at is not null
  for update;

  if not found then
    raise exception 'verified payout method required';
  end if;

  insert into public.pro_wallet_accounts (pro_id)
  values (v_pro_id)
  on conflict (pro_id) do nothing;

  perform 1 from public.pro_wallet_accounts
  where pro_id = v_pro_id
  for update;

  -- Recheck after taking the account lock to serialize concurrent retries.
  select id, pro_id, amount_dop
  into v_withdrawal_id, v_existing_pro_id, v_existing_amount
  from public.pro_wallet_withdrawals
  where idempotency_key = v_key;

  if found then
    if v_existing_pro_id = v_pro_id and v_existing_amount = p_amount_dop then
      return v_withdrawal_id;
    end if;
    raise exception 'idempotency key already used';
  end if;

  select coalesce(sum(case when direction = 'credit' then amount_dop else -amount_dop end), 0)
  into v_balance
  from public.pro_wallet_ledger
  where pro_id = v_pro_id;

  if p_amount_dop < v_minimum then
    raise exception 'minimum withdrawal is % DOP', v_minimum;
  end if;
  if p_amount_dop > v_balance then
    raise exception 'insufficient available balance';
  end if;

  insert into public.pro_wallet_withdrawals (
    pro_id, amount_dop, idempotency_key, provider, beneficiary_ref
  )
  values (
    v_pro_id, p_amount_dop, v_key, v_provider, v_beneficiary_ref
  )
  on conflict (idempotency_key) do nothing
  returning id into v_withdrawal_id;

  if v_withdrawal_id is null then
    select id, pro_id, amount_dop
    into v_withdrawal_id, v_existing_pro_id, v_existing_amount
    from public.pro_wallet_withdrawals
    where idempotency_key = v_key;
    if v_existing_pro_id = v_pro_id and v_existing_amount = p_amount_dop then
      return v_withdrawal_id;
    end if;
    raise exception 'idempotency key already used';
  end if;

  insert into public.pro_wallet_ledger (
    pro_id, entry_type, direction, amount_dop, withdrawal_id,
    source_key, description
  )
  values (
    v_pro_id, 'withdrawal_hold', 'debit', p_amount_dop, v_withdrawal_id,
    'withdrawal-hold:' || v_withdrawal_id::text, 'Retirada solicitada'
  );

  return v_withdrawal_id;
end;
$wallet_request_impl$;

revoke all on function private.request_pro_wallet_withdrawal(numeric, text)
  from public, anon, service_role;
grant execute on function private.request_pro_wallet_withdrawal(numeric, text)
  to authenticated;

create or replace function public.finalize_pro_wallet_withdrawal(
  p_withdrawal_id uuid,
  p_success boolean,
  p_provider text default null,
  p_provider_reference text default null,
  p_failure_reason text default null
)
returns void
language sql
security invoker
set search_path = ''
as $wallet_finalize_rpc$
  select private.finalize_pro_wallet_withdrawal(
    p_withdrawal_id, p_success, p_provider, p_provider_reference, p_failure_reason
  );
$wallet_finalize_rpc$;

revoke all on function public.finalize_pro_wallet_withdrawal(uuid, boolean, text, text, text)
  from public, anon, authenticated;
grant execute on function public.finalize_pro_wallet_withdrawal(uuid, boolean, text, text, text)
  to service_role;
