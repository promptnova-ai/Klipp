-- Anti-fraud earning eligibility: only a real, accepted, completed and
-- client-confirmed booking backed by exactly one verified capture can credit a PRO.

-- Payment proof/reconciliation fields are added here rather than assumed to
-- exist from the separate Stripe PR. This keeps the wallet migration safe on
-- the current production schema as well as QA.
alter table public.payments
  add column if not exists currency_code text not null default 'DOP',
  add column if not exists provider_amount_dop numeric(10,2),
  add column if not exists auth_hash_verified_at timestamptz,
  add column if not exists refund_required_at timestamptz,
  add column if not exists refund_reason text,
  add column if not exists reconciliation_required_at timestamptz,
  add column if not exists reconciliation_resolved_at timestamptz,
  add column if not exists reconciliation_resolved_by uuid,
  add column if not exists reconciliation_resolution text,
  add column if not exists refunded_at timestamptz,
  add column if not exists provider_refund_id text;

alter table public.payments
  add column if not exists currency_code text not null default 'DOP',
  add column if not exists provider_amount_dop numeric(10,2),
  add column if not exists auth_hash_verified_at timestamptz;

create table if not exists public.stripe_webhook_events (
  event_id text primary key,
  event_type text not null,
  payment_intent_id text,
  processing_status text not null default 'received'
    check (processing_status in ('received','processed')),
  received_at timestamptz not null default clock_timestamp(),
  processed_at timestamptz,
  last_error text
);
alter table public.stripe_webhook_events enable row level security;
revoke all on public.stripe_webhook_events from public, anon, authenticated;
grant select, insert, update on public.stripe_webhook_events to service_role;

create index if not exists booking_status_events_wallet_audit_idx
  on public.booking_status_events (booking_id, to_status, actor_id, occurred_at);

create unique index if not exists pro_wallet_one_earning_per_booking_uidx
  on public.pro_wallet_ledger (booking_id)
  where entry_type = 'earning_credit';

create unique index if not exists pro_wallet_one_hold_per_withdrawal_uidx
  on public.pro_wallet_ledger (withdrawal_id)
  where entry_type = 'withdrawal_hold' and withdrawal_id is not null;

create unique index if not exists pro_wallet_one_release_per_withdrawal_uidx
  on public.pro_wallet_ledger (withdrawal_id)
  where entry_type = 'withdrawal_release' and withdrawal_id is not null;

create or replace function private.is_verified_booking_payment(
  p_booking_id uuid,
  p_payment_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $wallet_payment_check$
declare
  v_booking public.bookings%rowtype;
  v_payment public.payments%rowtype;
  v_valid_capture_count integer;
begin
  select * into v_booking from public.bookings where id = p_booking_id;
  if not found or v_booking.pro_id is null or v_booking.client_id = v_booking.pro_id then
    return false;
  end if;

  select * into v_payment from public.payments
  where id = p_payment_id and booking_id = p_booking_id;

  if not found
     or v_payment.status not in ('held','released')
     or v_payment.amount_dop is distinct from v_booking.price_dop
     or v_payment.provider_amount_dop is distinct from v_booking.price_dop
     or v_payment.currency_code is distinct from 'DOP'
     or v_payment.refund_required_at is not null
     or v_payment.reconciliation_required_at is not null
     or v_payment.refunded_at is not null then
    return false;
  end if;

  if v_payment.provider = 'stripe' then
    if v_payment.provider_ref is null
       or v_payment.provider_ref !~ '^pi_[A-Za-z0-9]+$'
       or not exists (
         select 1 from public.stripe_webhook_events e
         where e.payment_intent_id = v_payment.provider_ref
           and e.event_type = 'payment_intent.succeeded'
           and e.processing_status = 'processed'
       ) then return false; end if;
  elsif v_payment.provider = 'azul' then
    if v_payment.provider_ref is null or v_payment.auth_hash_verified_at is null then
      return false;
    end if;
  else
    return false;
  end if;

  select count(*)::integer into v_valid_capture_count
  from public.payments p
  where p.booking_id = p_booking_id
    and p.status in ('held','released')
    and p.amount_dop = v_booking.price_dop
    and p.provider_amount_dop = v_booking.price_dop
    and p.currency_code = 'DOP'
    and p.refund_required_at is null
    and p.reconciliation_required_at is null
    and p.refunded_at is null
    and (
      (p.provider = 'stripe' and p.provider_ref ~ '^pi_[A-Za-z0-9]+$'
        and exists (
          select 1 from public.stripe_webhook_events e
          where e.payment_intent_id = p.provider_ref
            and e.event_type = 'payment_intent.succeeded'
            and e.processing_status = 'processed'
        ))
      or
      (p.provider = 'azul' and p.provider_ref is not null
        and p.auth_hash_verified_at is not null)
    );

  return v_valid_capture_count = 1;
end;
$wallet_payment_check$;

revoke all on function private.is_verified_booking_payment(uuid,uuid)
  from public, anon, authenticated, service_role;

create or replace function private.is_wallet_earning_eligible(
  p_booking_id uuid,
  p_payment_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $wallet_earning_eligibility$
declare
  v_booking public.bookings%rowtype;
  v_en_route_at timestamptz;
  v_arrived_at timestamptz;
  v_started_at timestamptz;
  v_completed_at timestamptz;
  v_confirmed_at timestamptz;
begin
  select * into v_booking from public.bookings where id = p_booking_id;

  if not found
     or v_booking.status <> 'confirmed'
     or v_booking.pro_id is null
     or v_booking.client_id = v_booking.pro_id
     or v_booking.accepted_at is null
     or v_booking.started_at is null
     or v_booking.completed_at is null
     or v_booking.confirmed_at is null
     or v_booking.est_minutes is null
     or v_booking.est_minutes <= 0
     or v_booking.price_dop <= 0
     or v_booking.pro_payout_dop <= 0
     or v_booking.commission_dop < 0
     or v_booking.pro_payout_dop <> v_booking.price_dop - v_booking.commission_dop
     or v_booking.completed_at < v_booking.started_at + interval '3 minutes'
     or v_booking.confirmed_at < v_booking.completed_at then
    return false;
  end if;

  if not exists (
    select 1 from public.booking_requests br
    where br.booking_id = v_booking.id
      and br.pro_id = v_booking.pro_id
      and br.status = 'accepted'
  ) then return false; end if;

  select min(occurred_at) into v_en_route_at
  from public.booking_status_events
  where booking_id = v_booking.id and from_status = 'scheduled'
    and to_status = 'en_route' and actor_id = v_booking.pro_id;

  select min(occurred_at) into v_arrived_at
  from public.booking_status_events
  where booking_id = v_booking.id and from_status = 'en_route'
    and to_status = 'arrived' and actor_id = v_booking.pro_id;

  select min(occurred_at) into v_started_at
  from public.booking_status_events
  where booking_id = v_booking.id and from_status = 'arrived'
    and to_status = 'in_progress' and actor_id = v_booking.pro_id;

  select min(occurred_at) into v_completed_at
  from public.booking_status_events
  where booking_id = v_booking.id and from_status = 'in_progress'
    and to_status = 'completed' and actor_id = v_booking.pro_id;

  select min(occurred_at) into v_confirmed_at
  from public.booking_status_events
  where booking_id = v_booking.id and from_status = 'completed'
    and to_status = 'confirmed' and actor_id = v_booking.client_id;

  if v_en_route_at is null or v_arrived_at is null or v_started_at is null
     or v_completed_at is null or v_confirmed_at is null
     or v_en_route_at > v_arrived_at
     or v_arrived_at > v_started_at
     or v_started_at > v_completed_at
     or v_completed_at > v_confirmed_at
     or v_started_at is distinct from v_booking.started_at
     or v_completed_at is distinct from v_booking.completed_at
     or v_confirmed_at is distinct from v_booking.confirmed_at then
    return false;
  end if;

  return private.is_verified_booking_payment(p_booking_id,p_payment_id);
end;
$wallet_earning_eligibility$;

revoke all on function private.is_wallet_earning_eligible(uuid,uuid)
  from public, anon, authenticated, service_role;

create or replace function private.validate_pro_wallet_ledger_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $wallet_ledger_insert_guard$
declare
  v_withdrawal public.pro_wallet_withdrawals%rowtype;
  v_earning public.pro_wallet_ledger%rowtype;
begin
  if new.entry_type = 'earning_credit' then
    if new.direction <> 'credit' or new.booking_id is null
       or new.payment_id is null or new.withdrawal_id is not null
       or new.source_key <> 'earning:' || new.payment_id::text
       or not private.is_wallet_earning_eligible(new.booking_id,new.payment_id) then
      raise exception 'earning credit rejected: booking, confirmation or verified payment requirements not met';
    end if;
    if not exists (
      select 1 from public.bookings b
      where b.id = new.booking_id and b.pro_id = new.pro_id
        and b.pro_payout_dop = new.amount_dop
    ) then
      raise exception 'earning credit amount or professional does not match the booking';
    end if;

  elsif new.entry_type = 'refund_reversal' then
    select * into v_earning from public.pro_wallet_ledger
    where payment_id = new.payment_id and entry_type = 'earning_credit';
    if new.direction <> 'debit' or new.booking_id is null
       or new.payment_id is null or not found
       or v_earning.pro_id <> new.pro_id
       or v_earning.booking_id <> new.booking_id
       or v_earning.amount_dop <> new.amount_dop
       or new.source_key <> 'refund:' || new.payment_id::text then
      raise exception 'refund reversal rejected: original earning does not match';
    end if;

  elsif new.entry_type in ('withdrawal_hold','withdrawal_release') then
    if new.withdrawal_id is null then raise exception 'withdrawal ledger entry requires a withdrawal'; end if;
    select * into v_withdrawal from public.pro_wallet_withdrawals where id = new.withdrawal_id;
    if not found or v_withdrawal.pro_id <> new.pro_id
       or v_withdrawal.amount_dop <> new.amount_dop then
      raise exception 'withdrawal ledger entry does not match the withdrawal';
    end if;
    if new.entry_type = 'withdrawal_hold' then
      if new.direction <> 'debit' or v_withdrawal.status <> 'requested'
         or new.source_key <> 'withdrawal-hold:' || new.withdrawal_id::text then
        raise exception 'withdrawal hold is not valid';
      end if;
    else
      if new.direction <> 'credit' or v_withdrawal.status <> 'failed'
         or new.source_key <> 'withdrawal-release:' || new.withdrawal_id::text
         or not exists (
           select 1 from public.pro_wallet_ledger h
           where h.withdrawal_id = new.withdrawal_id
             and h.entry_type = 'withdrawal_hold'
             and h.direction = 'debit' and h.amount_dop = new.amount_dop
         ) then
        raise exception 'withdrawal release is not valid';
      end if;
    end if;
  else
    raise exception 'manual wallet adjustments are disabled; use a separately audited finance workflow';
  end if;
  return new;
end;
$wallet_ledger_insert_guard$;

revoke all on function private.validate_pro_wallet_ledger_insert()
  from public, anon, authenticated, service_role;
drop trigger if exists pro_wallet_ledger_validate_insert on public.pro_wallet_ledger;
create trigger pro_wallet_ledger_validate_insert
  before insert on public.pro_wallet_ledger
  for each row execute function private.validate_pro_wallet_ledger_insert();

create or replace function private.reject_booking_status_event_mutation()
returns trigger
language plpgsql
set search_path = ''
as $booking_event_immutable$
begin
  raise exception 'booking status history is append-only';
end;
$booking_event_immutable$;
revoke all on function private.reject_booking_status_event_mutation()
  from public, anon, authenticated, service_role;
drop trigger if exists booking_status_events_append_only on public.booking_status_events;
create trigger booking_status_events_append_only
  before update or delete on public.booking_status_events
  for each row execute function private.reject_booking_status_event_mutation();
revoke update, delete, truncate on public.booking_status_events from service_role;

create or replace function private.refresh_pro_wallet_for_booking(p_booking_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $wallet_refresh_hardened$
declare
  v_booking public.bookings%rowtype;
  v_payment public.payments%rowtype;
begin
  select * into v_booking from public.bookings where id = p_booking_id for update;
  if not found or v_booking.pro_id is null then return; end if;

  for v_payment in select * from public.payments where booking_id = p_booking_id order by created_at loop
    if v_payment.status in ('held','released')
       and private.is_wallet_earning_eligible(v_booking.id,v_payment.id)
       and not exists (
         select 1 from public.pro_wallet_ledger
         where booking_id = v_booking.id and entry_type = 'earning_credit'
       ) then
      insert into public.pro_wallet_accounts (pro_id)
      values (v_booking.pro_id) on conflict (pro_id) do nothing;
      perform 1 from public.pro_wallet_accounts where pro_id = v_booking.pro_id for update;
      insert into public.pro_wallet_ledger (
        pro_id,entry_type,direction,amount_dop,booking_id,payment_id,source_key,description
      ) values (
        v_booking.pro_id,'earning_credit','credit',v_booking.pro_payout_dop,
        v_booking.id,v_payment.id,'earning:' || v_payment.id::text,
        'Ganancia por servicio realizado y confirmado por el cliente'
      ) on conflict (source_key) do nothing;

    elsif v_payment.status = 'refunded' and exists (
      select 1 from public.pro_wallet_ledger where source_key='earning:' || v_payment.id::text
    ) and not exists (
      select 1 from public.pro_wallet_ledger where source_key='refund:' || v_payment.id::text
    ) then
      insert into public.pro_wallet_accounts (pro_id)
      values (v_booking.pro_id) on conflict (pro_id) do nothing;
      perform 1 from public.pro_wallet_accounts where pro_id = v_booking.pro_id for update;
      insert into public.pro_wallet_ledger (
        pro_id,entry_type,direction,amount_dop,booking_id,payment_id,source_key,description
      )
      select v_booking.pro_id,'refund_reversal','debit',earning.amount_dop,
        v_booking.id,v_payment.id,'refund:' || v_payment.id::text,
        'Reversión de ganancia por reembolso'
      from public.pro_wallet_ledger earning
      where earning.source_key='earning:' || v_payment.id::text
      on conflict (source_key) do nothing;
    end if;
  end loop;
end;
$wallet_refresh_hardened$;
revoke all on function private.refresh_pro_wallet_for_booking(uuid)
  from public, anon, authenticated;
grant execute on function private.refresh_pro_wallet_for_booking(uuid) to service_role;

create or replace function private.get_my_pro_wallet()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $wallet_read_hardened$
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
  if v_pro_id is null then raise exception 'not authenticated'; end if;
  if not exists (select 1 from public.pro_profiles where user_id = v_pro_id) then
    raise exception 'professional profile required';
  end if;

  select coalesce(sum(case when direction='credit' then amount_dop else -amount_dop end),0)
  into v_available from public.pro_wallet_ledger where pro_id=v_pro_id;

  select coalesce(sum(b.pro_payout_dop),0),count(*)::integer
  into v_pending,v_pending_count
  from public.bookings b
  where b.pro_id=v_pro_id and b.status='completed'
    and b.started_at is not null and b.completed_at is not null
    and b.completed_at >= b.started_at + interval '3 minutes'
    and exists (
      select 1 from public.booking_status_events e
      where e.booking_id=b.id and e.from_status='in_progress'
        and e.to_status='completed' and e.actor_id=v_pro_id
    )
    and not exists (
      select 1 from public.pro_wallet_ledger l
      where l.booking_id=b.id and l.entry_type='earning_credit'
    )
    and exists (
      select 1 from public.payments p
      where p.booking_id=b.id and p.status='held'
        and p.amount_dop=b.price_dop and p.provider_amount_dop=b.price_dop
        and p.currency_code='DOP' and p.refund_required_at is null
        and p.reconciliation_required_at is null
        and (
          (p.provider='stripe' and exists (
            select 1 from public.stripe_webhook_events e
            where e.payment_intent_id=p.provider_ref
              and e.event_type='payment_intent.succeeded'
              and e.processing_status='processed'
          ))
          or (p.provider='azul' and p.auth_hash_verified_at is not null and p.provider_ref is not null)
        )
    );

  select coalesce(sum(case when entry_type='earning_credit' then amount_dop
                           when entry_type='refund_reversal' then -amount_dop else 0 end),0)
  into v_lifetime from public.pro_wallet_ledger where pro_id=v_pro_id;

  select minimum_withdrawal_dop,withdrawals_enabled into v_minimum,v_enabled
  from public.pro_wallet_config where id=1;

  select exists (
    select 1 from public.pro_payout_accounts
    where pro_id=v_pro_id and provider is not null and beneficiary_ref is not null and verified_at is not null
  ) into v_verified;

  select coalesce(jsonb_agg(row_to_json(tx)::jsonb order by tx.created_at desc),'[]'::jsonb)
  into v_transactions
  from (
    select l.id,l.entry_type,l.direction,l.amount_dop,l.description,l.created_at,
      l.booking_id,st.name as service_name,w.status as withdrawal_status
    from public.pro_wallet_ledger l
    left join public.bookings b on b.id=l.booking_id
    left join public.service_types st on st.id=b.service_type_id
    left join public.pro_wallet_withdrawals w on w.id=l.withdrawal_id
    where l.pro_id=v_pro_id order by l.created_at desc limit 25
  ) tx;

  return jsonb_build_object(
    'available_balance_dop',v_available,
    'pending_balance_dop',v_pending,
    'pending_services_count',coalesce(v_pending_count,0),
    'lifetime_earnings_dop',v_lifetime,
    'minimum_withdrawal_dop',coalesce(v_minimum,1000),
    'withdrawals_enabled',coalesce(v_enabled,false),
    'has_verified_payout_method',coalesce(v_verified,false),
    'transactions',v_transactions,
    'daily_earnings',coalesce((
      select jsonb_agg(jsonb_build_object('day',day_key,'amount_dop',amount_dop,'count_earnings',count_earnings) order by day_key)
      from (
        select (created_at at time zone 'America/Santo_Domingo')::date::text day_key,
          sum(case when direction='credit' then amount_dop else -amount_dop end) amount_dop,
          (count(*) filter(where entry_type='earning_credit') -
           count(*) filter(where entry_type='refund_reversal'))::integer count_earnings
        from public.pro_wallet_ledger
        where pro_id=v_pro_id and entry_type in ('earning_credit','refund_reversal')
          and created_at >= now()-interval '90 days'
        group by (created_at at time zone 'America/Santo_Domingo')::date
      ) daily
    ),'[]'::jsonb)
  );
end;
$wallet_read_hardened$;
revoke all on function private.get_my_pro_wallet() from public,anon;
grant execute on function private.get_my_pro_wallet() to authenticated;
