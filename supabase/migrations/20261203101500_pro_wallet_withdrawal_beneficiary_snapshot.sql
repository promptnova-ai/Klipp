-- Snapshot the verified beneficiary on each request and serialize failed-payout
-- reversals with wallet withdrawals/credits to prevent balance races.

alter table public.pro_wallet_withdrawals
  add column if not exists beneficiary_ref text;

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
  v_provider text;
  v_beneficiary_ref text;
  v_key text := coalesce(nullif(trim(p_idempotency_key), ''), gen_random_uuid()::text);
begin
  if v_pro_id is null then raise exception 'not authenticated'; end if;
  if p_amount_dop is null or p_amount_dop <= 0 then raise exception 'invalid withdrawal amount'; end if;
  if length(v_key) > 128 then raise exception 'invalid idempotency key'; end if;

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
    select id into v_withdrawal_id
    from public.pro_wallet_withdrawals
    where idempotency_key = v_key
      and pro_id = v_pro_id
      and amount_dop = p_amount_dop;
    if v_withdrawal_id is null then raise exception 'idempotency key already used'; end if;
    return v_withdrawal_id;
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

create or replace function private.finalize_pro_wallet_withdrawal(
  p_withdrawal_id uuid,
  p_success boolean,
  p_provider text default null,
  p_provider_reference text default null,
  p_failure_reason text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $wallet_finalize_impl$
declare
  v_withdrawal public.pro_wallet_withdrawals%rowtype;
begin
  select * into v_withdrawal
  from public.pro_wallet_withdrawals
  where id = p_withdrawal_id
  for update;

  if not found then raise exception 'withdrawal not found'; end if;
  if v_withdrawal.status in ('paid','failed','cancelled') then return; end if;

  perform 1 from public.pro_wallet_accounts
  where pro_id = v_withdrawal.pro_id
  for update;

  if p_success then
    update public.pro_wallet_withdrawals
    set status = 'paid',
      provider = coalesce(p_provider, v_withdrawal.provider),
      provider_reference = p_provider_reference,
      failure_reason = null, updated_at = now(), processed_at = now()
    where id = p_withdrawal_id;
  else
    update public.pro_wallet_withdrawals
    set status = 'failed',
      provider = coalesce(p_provider, v_withdrawal.provider),
      provider_reference = p_provider_reference,
      failure_reason = left(coalesce(p_failure_reason, 'Payout failed'), 500),
      updated_at = now(), processed_at = now()
    where id = p_withdrawal_id;

    insert into public.pro_wallet_ledger (
      pro_id, entry_type, direction, amount_dop, withdrawal_id,
      source_key, description
    )
    values (
      v_withdrawal.pro_id, 'withdrawal_release', 'credit',
      v_withdrawal.amount_dop, v_withdrawal.id,
      'withdrawal-release:' || v_withdrawal.id::text,
      'Fondos devueltos tras una retirada fallida'
    )
    on conflict (source_key) do nothing;
  end if;
end;
$wallet_finalize_impl$;

revoke all on function private.finalize_pro_wallet_withdrawal(uuid, boolean, text, text, text)
  from public, anon, authenticated;
grant execute on function private.finalize_pro_wallet_withdrawal(uuid, boolean, text, text, text)
  to service_role;
