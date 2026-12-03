-- Restrict wallet mutations to the SECURITY DEFINER database workflows.
-- Backend workers may read queue/ledger data and call the narrow finalization RPC,
-- but cannot write wallet rows directly with the service-role REST key.

revoke insert, update, delete, truncate, references, trigger
  on public.pro_wallet_ledger from service_role;
grant select on public.pro_wallet_ledger to service_role;

revoke insert, update, delete, truncate, references, trigger
  on public.pro_wallet_accounts, public.pro_wallet_withdrawals, public.pro_wallet_config
  from service_role;
grant select on public.pro_wallet_accounts, public.pro_wallet_withdrawals,
  public.pro_wallet_config to service_role;

create or replace function private.validate_pro_wallet_ledger_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $wallet_ledger_insert_guard_final$
declare
  v_withdrawal public.pro_wallet_withdrawals%rowtype;
  v_earning public.pro_wallet_ledger%rowtype;
  v_payment public.payments%rowtype;
  v_earning_found boolean;
  v_payment_found boolean;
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
    v_earning_found := found;
    select * into v_payment from public.payments
    where id = new.payment_id and booking_id = new.booking_id;
    v_payment_found := found;

    if new.direction <> 'debit' or new.booking_id is null
       or new.payment_id is null or not v_earning_found or not v_payment_found
       or v_earning.pro_id <> new.pro_id
       or v_earning.booking_id <> new.booking_id
       or v_earning.amount_dop <> new.amount_dop
       or new.source_key <> 'refund:' || new.payment_id::text
       or v_payment.status <> 'refunded'
       or v_payment.refunded_at is null then
      raise exception 'refund reversal rejected: original earning or provider refund state does not match';
    end if;

  elsif new.entry_type in ('withdrawal_hold','withdrawal_release') then
    if new.withdrawal_id is null then raise exception 'withdrawal ledger entry requires a withdrawal'; end if;
    select * into v_withdrawal from public.pro_wallet_withdrawals where id = new.withdrawal_id;
    if not found or v_withdrawal.pro_id <> new.pro_id
       or v_withdrawal.amount_dop <> new.amount_dop
       or v_withdrawal.provider is null
       or v_withdrawal.beneficiary_ref is null then
      raise exception 'withdrawal ledger entry does not match a verified-beneficiary request';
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
$wallet_ledger_insert_guard_final$;

revoke all on function private.validate_pro_wallet_ledger_insert()
  from public, anon, authenticated, service_role;
