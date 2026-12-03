-- Direct client mutations bypass the server-side booking state machine.
-- The app creates and advances bookings through authenticated RPCs only.
revoke insert, update, delete, truncate, references, trigger
  on public.bookings from authenticated;
grant select on public.bookings to authenticated;

-- Status history is written by the database trigger, never by a client or
-- arbitrary service-role REST call. Keep participant reads only.
revoke insert, update, delete, truncate, references, trigger
  on public.booking_status_events from authenticated, service_role;
grant select on public.booking_status_events to authenticated;
