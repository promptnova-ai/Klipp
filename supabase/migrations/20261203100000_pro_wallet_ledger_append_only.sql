-- Wallet ledger is append-only. Corrections and reversals must be new entries.
create or replace function private.reject_pro_wallet_ledger_mutation()
returns trigger
language plpgsql
set search_path = ''
as $wallet_ledger_immutable$
begin
  raise exception 'professional wallet ledger is append-only; insert a compensating entry';
end;
$wallet_ledger_immutable$;

revoke all on function private.reject_pro_wallet_ledger_mutation()
  from public, anon, authenticated, service_role;

drop trigger if exists pro_wallet_ledger_append_only on public.pro_wallet_ledger;
create trigger pro_wallet_ledger_append_only
  before update or delete on public.pro_wallet_ledger
  for each row execute function private.reject_pro_wallet_ledger_mutation();

revoke update, delete, truncate on public.pro_wallet_ledger from service_role;
grant select, insert on public.pro_wallet_ledger to service_role;
