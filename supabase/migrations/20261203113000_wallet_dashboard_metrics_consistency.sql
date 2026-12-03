-- Keep pending balances and dashboard service counts consistent with the
-- verified-capture rules. Refunds affect money totals, not the count of services
-- originally credited.

do $wallet_dashboard_metrics$
declare
  v_definition text;
  v_old_status text := 'where p.booking_id=b.id and p.status=''held''';
  v_new_status text := 'where p.booking_id=b.id and p.status in (''held'',''released'')';
  v_old_proof text := 'and p.amount_dop=b.price_dop and p.provider_amount_dop=b.price_dop';
  v_new_proof text := 'and p.held_at is not null and p.amount_dop=b.price_dop and p.provider_amount_dop=b.price_dop and p.refunded_at is null and p.provider_refund_id is null';
  v_old_count text := '(count(*) filter(where entry_type=''earning_credit'') -' || E'\n           ' ||
    'count(*) filter(where entry_type=''refund_reversal''))::integer count_earnings';
  v_new_count text := 'count(distinct booking_id) filter(where entry_type=''earning_credit'')::integer count_earnings';
begin
  v_definition := pg_get_functiondef('private.get_my_pro_wallet()'::regprocedure);

  if position(v_old_status in v_definition) = 0
     or position(v_old_proof in v_definition) = 0
     or position(v_old_count in v_definition) = 0 then
    raise exception 'wallet summary function did not match expected source; review migration manually';
  end if;

  v_definition := replace(v_definition,v_old_status,v_new_status);
  v_definition := replace(v_definition,v_old_proof,v_new_proof);
  v_definition := replace(v_definition,v_old_count,v_new_count);
  execute v_definition;
end;
$wallet_dashboard_metrics$;
