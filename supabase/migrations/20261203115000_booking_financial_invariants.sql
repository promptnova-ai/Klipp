-- Database-level booking finance invariants. A client cannot be the assigned
-- professional, and commission/payout arithmetic is never trusted from a caller.

do $booking_financial_constraints$
begin
  if not exists (select 1 from pg_constraint where conrelid='public.bookings'::regclass and conname='bookings_client_not_assigned_pro') then
    alter table public.bookings add constraint bookings_client_not_assigned_pro
      check (pro_id is null or client_id <> pro_id) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.bookings'::regclass and conname='bookings_price_positive') then
    alter table public.bookings add constraint bookings_price_positive
      check (price_dop > 0) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.bookings'::regclass and conname='bookings_commission_pct_range') then
    alter table public.bookings add constraint bookings_commission_pct_range
      check (commission_pct between 0 and 50) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.bookings'::regclass and conname='bookings_financial_split_consistent') then
    alter table public.bookings add constraint bookings_financial_split_consistent
      check (
        commission_dop >= 0
        and pro_payout_dop >= 0
        and commission_dop + pro_payout_dop = price_dop
      ) not valid;
  end if;
end;
$booking_financial_constraints$;

alter table public.bookings validate constraint bookings_client_not_assigned_pro;
alter table public.bookings validate constraint bookings_price_positive;
alter table public.bookings validate constraint bookings_commission_pct_range;
alter table public.bookings validate constraint bookings_financial_split_consistent;

create or replace function public.apply_booking_commission()
returns trigger
language plpgsql
security definer
set search_path = 'public'
as $booking_commission_safe_default$
declare
  v_commission_pct numeric(5,2);
begin
  select (value #>> '{}')::numeric
  into v_commission_pct
  from public.platform_settings
  where key = 'commission_pct';

  v_commission_pct := coalesce(v_commission_pct, 7.00);
  if v_commission_pct < 0 or v_commission_pct > 50 then
    raise exception 'platform commission setting is outside the allowed 0-50 percent range';
  end if;

  new.commission_pct := v_commission_pct;
  new.commission_dop := round(new.price_dop * v_commission_pct / 100, 2);
  new.pro_payout_dop := new.price_dop - new.commission_dop;
  return new;
end;
$booking_commission_safe_default$;
