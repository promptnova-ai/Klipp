-- Make the platform commission formula a database invariant and have the
-- wallet eligibility check use the same arithmetic as the booking trigger.

alter table public.bookings
  add constraint bookings_commission_formula_consistent
  check (
    commission_dop = round(price_dop * commission_pct / 100, 2)
    and pro_payout_dop = price_dop - commission_dop
  ) not valid;

alter table public.bookings
  validate constraint bookings_commission_formula_consistent;

do $wallet_commission_formula$
declare
  v_definition text;
  v_old text := 'or v_booking.pro_payout_dop <> v_booking.price_dop - v_booking.commission_dop';
  v_new text := 'or v_booking.commission_dop <> round(v_booking.price_dop * v_booking.commission_pct / 100, 2)' || E'\n     ' ||
    'or v_booking.pro_payout_dop <> v_booking.price_dop - v_booking.commission_dop';
begin
  v_definition := pg_get_functiondef('private.is_wallet_earning_eligible(uuid,uuid)'::regprocedure);
  if position(v_old in v_definition)=0 then
    raise exception 'wallet commission eligibility expression not found';
  end if;
  v_definition := replace(v_definition,v_old,v_new);
  execute v_definition;
end;
$wallet_commission_formula$;
