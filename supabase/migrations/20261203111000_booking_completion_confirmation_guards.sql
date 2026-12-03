-- Enforce minimum service activity and require an independently authenticated
-- client confirmation plus a verified captured payment before final confirmation.

create or replace function public.advance_booking(
  p_booking_id uuid,
  p_new_status public.booking_status
)
returns void
language plpgsql
security definer
set search_path = ''
as $booking_confirmation_guard$
declare
  v public.bookings%rowtype;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;

  select * into v
  from public.bookings
  where id = p_booking_id
  for update;

  if not found then raise exception 'booking not found'; end if;

  if exists (
    select 1 from public.booking_reassignment_requests r
    where r.booking_id = p_booking_id
      and r.original_pro_id = v.pro_id
      and r.status = 'pending'
      and r.expires_at > now()
  ) then
    raise exception 'booking temporarily locked while Klipp awaits the replacement professional response';
  end if;

  if auth.uid() = v.pro_id then
    if not (
      (v.status = 'scheduled' and p_new_status = 'en_route') or
      (v.status = 'en_route' and p_new_status = 'arrived') or
      (v.status = 'arrived' and p_new_status = 'in_progress') or
      (v.status = 'in_progress' and p_new_status = 'completed')
    ) then
      raise exception 'invalid transition';
    end if;

    if p_new_status = 'in_progress'
       and (v.equipment_confirmed_at is null
         or v.equipment_confirmed_by is distinct from auth.uid()) then
      raise exception 'equipment confirmation required';
    end if;

    if p_new_status = 'completed' then
      if v.started_at is null
         or clock_timestamp() < v.started_at + interval '3 minutes' then
        raise exception 'minimum service activity period has not elapsed';
      end if;
      if v.accepted_at is null or not exists (
        select 1 from public.booking_requests br
        where br.booking_id = v.id
          and br.pro_id = v.pro_id
          and br.status = 'accepted'
      ) then
        raise exception 'accepted professional assignment is required';
      end if;
      if not exists (
        select 1 from public.booking_status_events e
        where e.booking_id = v.id
          and e.from_status = 'arrived'
          and e.to_status = 'in_progress'
          and e.actor_id = v.pro_id
          and e.occurred_at = v.started_at
      ) then
        raise exception 'authenticated service start event is required';
      end if;
    end if;

  elsif auth.uid() = v.client_id then
    if not (v.status = 'completed' and p_new_status = 'confirmed') then
      raise exception 'invalid transition';
    end if;

    if v.started_at is null or v.completed_at is null
       or clock_timestamp() < v.completed_at
       or v.completed_at < v.started_at + interval '3 minutes'
       or v.accepted_at is null then
      raise exception 'service completion evidence is incomplete';
    end if;

    if not exists (
      select 1 from public.booking_requests br
      where br.booking_id = v.id
        and br.pro_id = v.pro_id
        and br.status = 'accepted'
    ) then
      raise exception 'accepted professional assignment is required';
    end if;

    if not exists (
      select 1 from public.booking_status_events e
      where e.booking_id = v.id
        and e.from_status = 'in_progress'
        and e.to_status = 'completed'
        and e.actor_id = v.pro_id
        and e.occurred_at = v.completed_at
    ) then
      raise exception 'professional completion event is missing';
    end if;

    if not exists (
      select 1 from public.payments p
      where p.booking_id = v.id
        and private.is_verified_booking_payment(v.id,p.id)
    ) then
      raise exception 'verified captured payment is required before client confirmation';
    end if;

  else
    raise exception 'not allowed';
  end if;

  update public.bookings set
    status = p_new_status,
    en_route_at = case when p_new_status = 'en_route' then now() else en_route_at end,
    arrived_at = case when p_new_status = 'arrived' then now() else arrived_at end,
    started_at = case when p_new_status = 'in_progress' then now() else started_at end,
    completed_at = case when p_new_status = 'completed' then now() else completed_at end,
    confirmed_at = case when p_new_status = 'confirmed' then now() else confirmed_at end
  where id = p_booking_id;
end;
$booking_confirmation_guard$;

revoke all on function public.advance_booking(uuid,public.booking_status) from public,anon;
grant execute on function public.advance_booking(uuid,public.booking_status) to authenticated;
