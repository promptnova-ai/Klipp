-- AZUL's trusted transaction identity is the merchant order number plus RRN;
-- do not depend on the generic Stripe provider_ref field for this adapter.

create or replace function private.is_verified_booking_payment(
  p_booking_id uuid,
  p_payment_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $wallet_payment_azul_proof$
declare
  v_booking public.bookings%rowtype;
  v_payment public.payments%rowtype;
  v_valid_capture_count integer;
begin
  select * into v_booking from public.bookings where id = p_booking_id;
  if not found or v_booking.pro_id is null or v_booking.client_id = v_booking.pro_id then
    return false;
  end if;

  if exists (
    select 1 from public.payments unresolved
    where unresolved.booking_id = p_booking_id
      and (unresolved.refund_required_at is not null
        or unresolved.reconciliation_required_at is not null)
  ) then return false; end if;

  select * into v_payment from public.payments
  where id = p_payment_id and booking_id = p_booking_id;

  if not found
     or v_payment.status not in ('held','released')
     or v_payment.held_at is null
     or v_payment.amount_dop is distinct from v_booking.price_dop
     or v_payment.provider_amount_dop is distinct from v_booking.price_dop
     or v_payment.currency_code is distinct from 'DOP'
     or v_payment.refund_required_at is not null
     or v_payment.reconciliation_required_at is not null
     or v_payment.refunded_at is not null
     or v_payment.provider_refund_id is not null then
    return false;
  end if;

  if lower(v_payment.provider) = 'stripe' then
    if v_payment.provider_ref is null
       or v_payment.provider_ref !~ '^pi_[A-Za-z0-9]+$'
       or not exists (
         select 1 from public.stripe_webhook_events e
         where e.payment_intent_id = v_payment.provider_ref
           and e.event_type = 'payment_intent.succeeded'
           and e.processing_status = 'processed'
       ) then return false; end if;
  elsif lower(v_payment.provider) = 'azul' then
    if v_payment.provider_order_number is null
       or v_payment.rrn is null
       or v_payment.response_code is null
       or v_payment.auth_hash_verified_at is null then
      return false;
    end if;
  else
    return false;
  end if;

  select count(*)::integer into v_valid_capture_count
  from public.payments p
  where p.booking_id = p_booking_id
    and p.status in ('held','released')
    and p.held_at is not null
    and p.amount_dop = v_booking.price_dop
    and p.provider_amount_dop = v_booking.price_dop
    and p.currency_code = 'DOP'
    and p.refund_required_at is null
    and p.reconciliation_required_at is null
    and p.refunded_at is null
    and p.provider_refund_id is null
    and (
      (lower(p.provider) = 'stripe' and p.provider_ref ~ '^pi_[A-Za-z0-9]+$'
        and exists (
          select 1 from public.stripe_webhook_events e
          where e.payment_intent_id = p.provider_ref
            and e.event_type = 'payment_intent.succeeded'
            and e.processing_status = 'processed'
        ))
      or
      (lower(p.provider) = 'azul'
        and p.provider_order_number is not null
        and p.rrn is not null
        and p.response_code is not null
        and p.auth_hash_verified_at is not null)
    );

  return v_valid_capture_count = 1;
end;
$wallet_payment_azul_proof$;

revoke all on function private.is_verified_booking_payment(uuid,uuid)
  from public, anon, authenticated, service_role;

do $wallet_summary_azul_proof$
declare
  v_definition text;
  v_old text := '(p.provider=''azul'' and p.auth_hash_verified_at is not null and p.provider_ref is not null)';
  v_new text := '(lower(p.provider)=''azul'' and p.auth_hash_verified_at is not null and p.provider_order_number is not null and p.rrn is not null and p.response_code is not null)';
begin
  v_definition := pg_get_functiondef('private.get_my_pro_wallet()'::regprocedure);
  if position(v_old in v_definition)=0 then
    raise exception 'wallet pending AZUL proof condition not found';
  end if;
  v_definition := replace(v_definition,v_old,v_new);
  v_definition := replace(v_definition,'p.provider=''stripe''','lower(p.provider)=''stripe''');
  execute v_definition;
end;
$wallet_summary_azul_proof$;
