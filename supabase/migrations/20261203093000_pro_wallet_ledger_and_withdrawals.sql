-- Klipp PRO wallet foundation.
-- Wallet balances are derived from an immutable ledger. Client roles cannot
-- write ledger rows, withdrawal requests, provider references, or wallet config.
-- Real withdrawals stay disabled until a payout provider and KYB are approved.

create table if not exists public.pro_wallet_config (
  id smallint primary key check (id = 1),
  minimum_withdrawal_dop numeric(12,2) not null default 1000 check (minimum_withdrawal_dop > 0),
  withdrawals_enabled boolean not null default false,
  updated_at timestamptz not null default now()
);

insert into public.pro_wallet_config (id, minimum_withdrawal_dop, withdrawals_enabled)
values (1, 1000, false)
on conflict (id) do nothing;

create table if not exists public.pro_wallet_accounts (
  pro_id uuid primary key references public.pro_profiles(user_id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.pro_payout_accounts
  add column if not exists provider text,
  add column if not exists beneficiary_ref text,
  add column if not exists verified_at timestamptz;

create table if not exists public.pro_wallet_withdrawals (
  id uuid primary key default gen_random_uuid(),
  pro_id uuid not null references public.pro_profiles(user_id),
  amount_dop numeric(12,2) not null check (amount_dop > 0),
  status text not null default 'requested'
    check (status in ('requested','processing','paid','failed','cancelled')),
  provider text,
  provider_reference text,
  idempotency_key text not null unique,
  failure_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  processed_at timestamptz
);

create index if not exists pro_wallet_withdrawals_pro_created_idx
  on public.pro_wallet_withdrawals (pro_id, created_at desc);

create table if not exists public.pro_wallet_ledger (
  id uuid primary key default gen_random_uuid(),
  pro_id uuid not null references public.pro_profiles(user_id),
  entry_type text not null
    check (entry_type in ('earning_credit','withdrawal_hold','withdrawal_release','refund_reversal','admin_adjustment')),
  direction text not null check (direction in ('credit','debit')),
  amount_dop numeric(12,2) not null check (amount_dop > 0),
  booking_id uuid references public.bookings(id),
  payment_id uuid references public.payments(id),
  withdrawal_id uuid references public.pro_wallet_withdrawals(id),
  source_key text not null unique,
  description text,
  created_at timestamptz not null default now()
);

create index if not exists pro_wallet_ledger_pro_created_idx
  on public.pro_wallet_ledger (pro_id, created_at desc);
create index if not exists pro_wallet_ledger_booking_idx
  on public.pro_wallet_ledger (booking_id);
create index if not exists pro_wallet_ledger_payment_idx
  on public.pro_wallet_ledger (payment_id);

alter table public.pro_wallet_config enable row level security;
alter table public.pro_wallet_accounts enable row level security;
alter table public.pro_wallet_withdrawals enable row level security;
alter table public.pro_wallet_ledger enable row level security;

revoke all on public.pro_wallet_config, public.pro_wallet_accounts,
  public.pro_wallet_withdrawals, public.pro_wallet_ledger
  from public, anon, authenticated;

grant all on public.pro_wallet_config, public.pro_wallet_accounts,
  public.pro_wallet_withdrawals, public.pro_wallet_ledger to service_role;

comment on table public.pro_wallet_ledger is
  'Append-only wallet movements. Amounts are positive; direction determines balance impact. Credits and debits are represented as compensating entries.';
comment on table public.pro_wallet_withdrawals is
  'Withdrawal requests. A ledger hold reserves funds until a trusted payout integration marks the request paid or failed.';
comment on column public.pro_payout_accounts.beneficiary_ref is
  'Opaque beneficiary identifier returned by an approved payout provider; never a bank account number.';
comment on column public.pro_payout_accounts.verified_at is
  'Set only by trusted backend after payout-provider beneficiary verification.';

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;

create or replace function private.refresh_pro_wallet_for_booking(p_booking_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.bookings%rowtype;
  v_payment public.payments%rowtype;
begin
  select * into v_booking
  from public.bookings
  where id = p_booking_id
  for update;

  if not found or v_booking.pro_id is null then
    return;
  end if;

  for v_payment in
    select * from public.payments
    where booking_id = p_booking_id
      and status in ('released','refunded')
    order by created_at
  loop
    if v_payment.status = 'released' and v_booking.status = 'confirmed'
       and v_booking.pro_payout_dop > 0
       and not exists (
         select 1
         from public.pro_wallet_ledger active_earning
         where active_earning.booking_id = v_booking.id
           and active_earning.entry_type = 'earning_credit'
           and not exists (
             select 1 from public.pro_wallet_ledger reversal
             where reversal.payment_id = active_earning.payment_id
               and reversal.entry_type = 'refund_reversal'
           )
       ) then
      insert into public.pro_wallet_accounts (pro_id)
      values (v_booking.pro_id)
      on conflict (pro_id) do nothing;

      perform 1 from public.pro_wallet_accounts
      where pro_id = v_booking.pro_id
      for update;

      insert into public.pro_wallet_ledger (
        pro_id, entry_type, direction, amount_dop, booking_id, payment_id,
        source_key, description
      )
      values (
        v_booking.pro_id, 'earning_credit', 'credit', v_booking.pro_payout_dop,
        v_booking.id, v_payment.id, 'earning:' || v_payment.id::text,
        'Ganancia por servicio confirmado'
      )
      on conflict (source_key) do nothing;
    elsif v_payment.status = 'refunded' then
      if exists (
        select 1 from public.pro_wallet_ledger
        where source_key = 'earning:' || v_payment.id::text
      ) then
        insert into public.pro_wallet_accounts (pro_id)
        values (v_booking.pro_id)
        on conflict (pro_id) do nothing;

        perform 1 from public.pro_wallet_accounts
        where pro_id = v_booking.pro_id
        for update;

        insert into public.pro_wallet_ledger (
          pro_id, entry_type, direction, amount_dop, booking_id, payment_id,
          source_key, description
        )
        select
          v_booking.pro_id, 'refund_reversal', 'debit', earning.amount_dop,
          v_booking.id, v_payment.id, 'refund:' || v_payment.id::text,
          'Reversión de ganancia por reembolso'
        from public.pro_wallet_ledger earning
        where earning.source_key = 'earning:' || v_payment.id::text
        on conflict (source_key) do nothing;
      end if;
    end if;
  end loop;
end;
$$;

revoke all on function private.refresh_pro_wallet_for_booking(uuid)
  from public, anon, authenticated;
grant execute on function private.refresh_pro_wallet_for_booking(uuid) to service_role;

create or replace function private.sync_pro_wallet_source()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'payments' then
    perform private.refresh_pro_wallet_for_booking(new.booking_id);
  else
    perform private.refresh_pro_wallet_for_booking(new.id);
  end if;
  return new;
end;
$$;

revoke all on function private.sync_pro_wallet_source()
  from public, anon, authenticated;

drop trigger if exists payments_sync_pro_wallet on public.payments;
create trigger payments_sync_pro_wallet
  after insert or update of status on public.payments
  for each row execute function private.sync_pro_wallet_source();

drop trigger if exists bookings_sync_pro_wallet on public.bookings;
create trigger bookings_sync_pro_wallet
  after update of status on public.bookings
  for each row execute function private.sync_pro_wallet_source();

create or replace function private.get_my_pro_wallet()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pro_id uuid := auth.uid();
  v_available numeric(12,2);
  v_pending numeric(12,2);
  v_pending_count integer;
  v_lifetime numeric(12,2);
  v_minimum numeric(12,2);
  v_enabled boolean;
  v_verified boolean;
  v_transactions jsonb;
begin
  if v_pro_id is null then
    raise exception 'not authenticated';
  end if;

  if not exists (select 1 from public.pro_profiles where user_id = v_pro_id) then
    raise exception 'professional profile required';
  end if;

  insert into public.pro_wallet_accounts (pro_id)
  values (v_pro_id)
  on conflict (pro_id) do nothing;

  select coalesce(sum(case when direction = 'credit' then amount_dop else -amount_dop end), 0)
  into v_available
  from public.pro_wallet_ledger
  where pro_id = v_pro_id;

  select coalesce(sum(b.pro_payout_dop), 0)
  into v_pending
  from public.bookings b
  where b.pro_id = v_pro_id
    and b.status = 'completed'
    and exists (
      select 1 from public.payments p
      where p.booking_id = b.id and p.status = 'held'
    );

  select count(*)::integer
  into v_pending_count
  from public.bookings b
  where b.pro_id = v_pro_id
    and b.status = 'completed'
    and exists (
      select 1 from public.payments p
      where p.booking_id = b.id and p.status = 'held'
    );

  select coalesce(sum(case when entry_type = 'earning_credit' then amount_dop
                           when entry_type = 'refund_reversal' then -amount_dop
                           else 0 end), 0)
  into v_lifetime
  from public.pro_wallet_ledger
  where pro_id = v_pro_id;

  select minimum_withdrawal_dop, withdrawals_enabled
  into v_minimum, v_enabled
  from public.pro_wallet_config
  where id = 1;

  select exists (
    select 1 from public.pro_payout_accounts
    where pro_id = v_pro_id
      and provider is not null
      and beneficiary_ref is not null
      and verified_at is not null
  ) into v_verified;

  select coalesce(jsonb_agg(row_to_json(tx)::jsonb order by tx.created_at desc), '[]'::jsonb)
  into v_transactions
  from (
    select l.id, l.entry_type, l.direction, l.amount_dop, l.description,
      l.created_at, l.booking_id, st.name as service_name,
      w.status as withdrawal_status
    from public.pro_wallet_ledger l
    left join public.bookings b on b.id = l.booking_id
    left join public.service_types st on st.id = b.service_type_id
    left join public.pro_wallet_withdrawals w on w.id = l.withdrawal_id
    where l.pro_id = v_pro_id
    order by l.created_at desc
    limit 25
  ) tx;

  return jsonb_build_object(
    'available_balance_dop', v_available,
    'pending_balance_dop', v_pending,
    'pending_services_count', coalesce(v_pending_count, 0),
    'lifetime_earnings_dop', v_lifetime,
    'minimum_withdrawal_dop', coalesce(v_minimum, 1000),
    'withdrawals_enabled', coalesce(v_enabled, false),
    'has_verified_payout_method', coalesce(v_verified, false),
    'transactions', v_transactions,
    'daily_earnings', coalesce((
      select jsonb_agg(jsonb_build_object('day', day_key, 'amount_dop', amount_dop, 'count_earnings', count_earnings) order by day_key)
      from (
        select (created_at at time zone 'America/Santo_Domingo')::date::text as day_key,
          sum(case when direction = 'credit' then amount_dop else -amount_dop end) as amount_dop,
          (count(*) filter (where entry_type = 'earning_credit') - count(*) filter (where entry_type = 'refund_reversal'))::integer as count_earnings
        from public.pro_wallet_ledger
        where pro_id = v_pro_id
          and entry_type in ('earning_credit','refund_reversal')
          and created_at >= now() - interval '90 days'
        group by (created_at at time zone 'America/Santo_Domingo')::date
      ) daily
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function private.get_my_pro_wallet() from public, anon;
grant execute on function private.get_my_pro_wallet() to authenticated;



-- Exposed wrappers are SECURITY INVOKER; privileged implementations live in
-- the non-exposed private schema and enforce auth.uid() ownership themselves.
create or replace function public.get_my_pro_wallet()
returns jsonb
language sql
security invoker
set search_path = ''
as $wallet_read$ select private.get_my_pro_wallet(); $wallet_read$;
revoke all on function public.get_my_pro_wallet() from public, anon;
grant execute on function public.get_my_pro_wallet() to authenticated;

create or replace function private.request_pro_wallet_withdrawal(
  p_amount_dop numeric,
  p_idempotency_key text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pro_id uuid := auth.uid();
  v_minimum numeric(12,2);
  v_enabled boolean;
  v_balance numeric(12,2);
  v_withdrawal_id uuid;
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

  if not exists (
    select 1 from public.pro_payout_accounts
    where pro_id = v_pro_id
      and provider is not null
      and beneficiary_ref is not null
      and verified_at is not null
  ) then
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

  insert into public.pro_wallet_withdrawals (pro_id, amount_dop, idempotency_key)
  values (v_pro_id, p_amount_dop, v_key)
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
$$;

revoke all on function private.request_pro_wallet_withdrawal(numeric, text)
  from public, anon;
grant execute on function private.request_pro_wallet_withdrawal(numeric, text)
  to authenticated;



create or replace function public.request_pro_wallet_withdrawal(
  p_amount_dop numeric,
  p_idempotency_key text default null
)
returns uuid
language sql
security invoker
set search_path = ''
as $wallet_request$ select private.request_pro_wallet_withdrawal(p_amount_dop, p_idempotency_key); $wallet_request$;
revoke all on function public.request_pro_wallet_withdrawal(numeric, text) from public, anon;
grant execute on function public.request_pro_wallet_withdrawal(numeric, text) to authenticated;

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
as $$
declare
  v_withdrawal public.pro_wallet_withdrawals%rowtype;
begin
  select * into v_withdrawal
  from public.pro_wallet_withdrawals
  where id = p_withdrawal_id
  for update;

  if not found then raise exception 'withdrawal not found'; end if;
  if v_withdrawal.status in ('paid','failed','cancelled') then return; end if;

  if p_success then
    update public.pro_wallet_withdrawals
    set status = 'paid', provider = p_provider,
      provider_reference = p_provider_reference,
      failure_reason = null, updated_at = now(), processed_at = now()
    where id = p_withdrawal_id;
  else
    update public.pro_wallet_withdrawals
    set status = 'failed', provider = p_provider,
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
$$;

revoke all on function private.finalize_pro_wallet_withdrawal(uuid, boolean, text, text, text)
  from public, anon, authenticated;
grant execute on function private.finalize_pro_wallet_withdrawal(uuid, boolean, text, text, text)
  to service_role;
