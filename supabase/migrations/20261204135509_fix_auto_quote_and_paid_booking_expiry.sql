CREATE OR REPLACE FUNCTION public.get_auto_service_quote_v3(
  p_service_type_id integer,
  p_pricing_tier_id integer,
  p_lat double precision,
  p_lng double precision,
  p_scheduled_start timestamptz
)
RETURNS TABLE(
  min_price_dop numeric,
  max_price_dop numeric,
  recommended_price_dop numeric,
  recommended_est_minutes integer,
  professional_count integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $function$
DECLARE
  v_point extensions.geography;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;
  IF p_service_type_id IS NULL
     OR p_lat IS NULL OR p_lat NOT BETWEEN -90 AND 90
     OR p_lng IS NULL OR p_lng NOT BETWEEN -180 AND 180
     OR p_scheduled_start IS NULL
     OR p_scheduled_start <= clock_timestamp() - interval '10 minutes' THEN
    RAISE EXCEPTION 'invalid service quote request';
  END IF;

  v_point := extensions.st_setsrid(
    extensions.st_makepoint(p_lng, p_lat), 4326
  )::extensions.geography;

  RETURN QUERY
  WITH eligible AS (
    SELECT
      pp.user_id,
      (CASE WHEN p_pricing_tier_id IS NULL THEN ps.base_price_dop ELSE tp.price_dop END)::numeric AS price_dop,
      (CASE WHEN p_pricing_tier_id IS NULL THEN ps.est_minutes ELSE tp.est_minutes END)::integer AS est_minutes,
      pp.rating_avg,
      pp.jobs_completed,
      extensions.st_distance(
        extensions.st_setsrid(extensions.st_makepoint(pr.longitude, pr.latitude), 4326)::extensions.geography,
        v_point
      ) AS distance_m
    FROM public.pro_profiles pp
    JOIN public.pro_presence pr ON pr.pro_id = pp.user_id
    JOIN public.pro_services ps
      ON ps.pro_id = pp.user_id
     AND ps.service_type_id = p_service_type_id
     AND ps.active
    LEFT JOIN public.pro_service_tier_prices tp
      ON tp.pro_service_id = ps.id
     AND tp.pricing_tier_id = p_pricing_tier_id
     AND tp.active
    WHERE pp.active
      AND pp.verification_status = 'approved'
      AND pp.equipment_policy_accepted_at IS NOT NULL
      AND pp.accepts_auto_assign
      AND pp.service_area_latitude IS NOT NULL
      AND pp.service_area_longitude IS NOT NULL
      AND pp.service_area_radius_m IS NOT NULL
      AND pr.is_online
      AND pr.last_seen_at >= clock_timestamp() - interval '90 seconds'
      AND (p_pricing_tier_id IS NULL OR tp.price_dop IS NOT NULL)
      AND (CASE WHEN p_pricing_tier_id IS NULL THEN ps.base_price_dop ELSE tp.price_dop END) > 0
      AND (CASE WHEN p_pricing_tier_id IS NULL THEN ps.est_minutes ELSE tp.est_minutes END) > 0
      AND extensions.st_dwithin(
        extensions.st_setsrid(
          extensions.st_makepoint(pp.service_area_longitude, pp.service_area_latitude), 4326
        )::extensions.geography,
        v_point,
        pp.service_area_radius_m
      )
      AND (p_scheduled_start AT TIME ZONE 'America/Santo_Domingo')::date
        = ((p_scheduled_start + make_interval(mins =>
          CASE WHEN p_pricing_tier_id IS NULL THEN ps.est_minutes ELSE tp.est_minutes END
        )) AT TIME ZONE 'America/Santo_Domingo')::date
      AND EXISTS (
        SELECT 1
        FROM public.pro_availability av
        WHERE av.pro_id = pp.user_id
          AND av.weekday = extract(isodow from (p_scheduled_start AT TIME ZONE 'America/Santo_Domingo'))::smallint
          AND av.start_time <= (p_scheduled_start AT TIME ZONE 'America/Santo_Domingo')::time
          AND av.end_time >= (
            (p_scheduled_start + make_interval(mins =>
              CASE WHEN p_pricing_tier_id IS NULL THEN ps.est_minutes ELSE tp.est_minutes END
            )) AT TIME ZONE 'America/Santo_Domingo'
          )::time
      )
      AND NOT EXISTS (
        SELECT 1
        FROM public.bookings ob
        WHERE ob.pro_id = pp.user_id
          AND ob.status IN ('awaiting_payment','scheduled','en_route','arrived','in_progress')
          AND tstzrange(
            ob.scheduled_start - interval '60 minutes',
            ob.scheduled_start + make_interval(mins => ob.est_minutes) + interval '60 minutes',
            '[)'
          ) && tstzrange(
            p_scheduled_start,
            p_scheduled_start + make_interval(mins =>
              CASE WHEN p_pricing_tier_id IS NULL THEN ps.est_minutes ELSE tp.est_minutes END
            ),
            '[)'
          )
      )
      AND NOT EXISTS (
        SELECT 1
        FROM public.booking_requests pending_offer
        JOIN public.bookings pending_booking ON pending_booking.id = pending_offer.booking_id
        WHERE pending_offer.pro_id = pp.user_id
          AND pending_offer.status = 'pending'
          AND pending_offer.expires_at > clock_timestamp()
          AND pending_booking.status = 'requested'
          AND tstzrange(
            pending_booking.scheduled_start - interval '60 minutes',
            pending_booking.scheduled_start + make_interval(mins => pending_booking.est_minutes) + interval '60 minutes',
            '[)'
          ) && tstzrange(
            p_scheduled_start,
            p_scheduled_start + make_interval(mins =>
              CASE WHEN p_pricing_tier_id IS NULL THEN ps.est_minutes ELSE tp.est_minutes END
            ),
            '[)'
          )
      )
      AND NOT EXISTS (
        SELECT 1
        FROM public.booking_reassignment_requests pending_reassignment
        JOIN public.bookings reassignment_booking ON reassignment_booking.id = pending_reassignment.booking_id
        WHERE pending_reassignment.replacement_pro_id = pp.user_id
          AND pending_reassignment.status = 'pending'
          AND pending_reassignment.expires_at > clock_timestamp()
          AND tstzrange(
            reassignment_booking.scheduled_start - interval '60 minutes',
            reassignment_booking.scheduled_start + make_interval(mins => reassignment_booking.est_minutes) + interval '60 minutes',
            '[)'
          ) && tstzrange(
            p_scheduled_start,
            p_scheduled_start + make_interval(mins =>
              CASE WHEN p_pricing_tier_id IS NULL THEN ps.est_minutes ELSE tp.est_minutes END
            ),
            '[)'
          )
      )
  )
  SELECT
    min(eligible.price_dop),
    max(eligible.price_dop),
    (SELECT e.price_dop FROM eligible e
      ORDER BY e.price_dop ASC, e.distance_m ASC, e.rating_avg DESC, e.jobs_completed DESC, e.user_id ASC
      LIMIT 1),
    (SELECT e.est_minutes FROM eligible e
      ORDER BY e.price_dop ASC, e.distance_m ASC, e.rating_avg DESC, e.jobs_completed DESC, e.user_id ASC
      LIMIT 1),
    count(DISTINCT eligible.user_id)::integer
  FROM eligible;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_auto_service_quote_v3(integer, integer, double precision, double precision, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_auto_service_quote_v3(integer, integer, double precision, double precision, timestamptz) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.get_auto_service_price_estimate_v2(integer, integer, double precision, double precision) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_auto_service_price_estimate_v2(integer, integer, double precision, double precision) TO service_role;

CREATE OR REPLACE FUNCTION public.create_prepaid_service_booking_at_location(
  p_service_type_id integer,
  p_pricing_tier_id integer,
  p_pro_id uuid,
  p_lat double precision,
  p_lng double precision,
  p_address_text text,
  p_landmark_notes text,
  p_scheduled_start timestamptz,
  p_expected_price_dop numeric,
  p_expected_est_minutes integer,
  p_mode public.assignment_mode,
  p_idempotency_key uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_booking_id uuid;
  v_quote record;
  v_booking record;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  IF p_mode = 'auto' THEN
    IF p_pro_id IS NOT NULL THEN
      RAISE EXCEPTION 'automatic assignment cannot target one professional';
    END IF;
    SELECT *
    INTO v_quote
    FROM public.get_auto_service_quote_v3(
      p_service_type_id, p_pricing_tier_id, p_lat, p_lng, p_scheduled_start
    );
    IF v_quote.professional_count IS NULL OR v_quote.professional_count = 0 THEN
      RAISE EXCEPTION 'no online verified professional with matching availability and price covers this location and time';
    END IF;
    IF p_expected_price_dop IS DISTINCT FROM v_quote.recommended_price_dop
       OR p_expected_est_minutes IS DISTINCT FROM v_quote.recommended_est_minutes THEN
      RAISE EXCEPTION 'automatic service quote changed; refresh and confirm the updated price and duration';
    END IF;
  ELSIF p_mode = 'manual' THEN
    IF p_pro_id IS NULL THEN
      RAISE EXCEPTION 'manual assignment requires a selected professional';
    END IF;
  ELSE
    RAISE EXCEPTION 'invalid assignment mode';
  END IF;

  v_booking_id := public.create_stripe_prepaid_service_booking_at_location(
    p_service_type_id,
    p_pricing_tier_id,
    p_pro_id,
    p_lat,
    p_lng,
    p_address_text,
    p_landmark_notes,
    p_scheduled_start,
    p_expected_price_dop,
    p_expected_est_minutes,
    p_mode,
    p_idempotency_key
  );

  IF p_mode = 'auto' THEN
    UPDATE public.bookings
    SET est_minutes = v_quote.recommended_est_minutes
    WHERE id = v_booking_id
      AND status = 'payment_pending'
      AND price_dop = v_quote.recommended_price_dop;

    IF NOT FOUND THEN
      SELECT status::text, price_dop, est_minutes
      INTO v_booking
      FROM public.bookings
      WHERE id = v_booking_id;

      IF NOT FOUND
         OR v_booking.price_dop IS DISTINCT FROM v_quote.recommended_price_dop
         OR v_booking.est_minutes IS DISTINCT FROM v_quote.recommended_est_minutes
         OR v_booking.status NOT IN ('requested','scheduled','en_route','arrived','in_progress') THEN
        RAISE EXCEPTION 'prepaid booking could not be aligned with the current automatic quote';
      END IF;
    END IF;
  END IF;

  RETURN v_booking_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.create_prepaid_service_booking_at_location(
  integer, integer, uuid, double precision, double precision, text, text,
  timestamptz, numeric, integer, public.assignment_mode, uuid
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_prepaid_service_booking_at_location(
  integer, integer, uuid, double precision, double precision, text, text,
  timestamptz, numeric, integer, public.assignment_mode, uuid
) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.expire_unaccepted_paid_bookings()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_record record;
  v_count integer := 0;
BEGIN
  FOR v_record IN
    SELECT b.id AS booking_id, p.id AS payment_id
    FROM public.bookings b
    JOIN public.payments p ON p.booking_id = b.id
    WHERE b.status = 'requested'
      AND p.provider = 'azul'
      AND p.status = 'held'
      AND p.refund_required_at IS NULL
      AND p.held_at <= clock_timestamp() - interval '10 minutes'
      AND NOT EXISTS (
        SELECT 1
        FROM public.booking_requests active_request
        WHERE active_request.booking_id = b.id
          AND active_request.status = 'pending'
          AND active_request.expires_at > clock_timestamp()
      )
    FOR UPDATE OF b, p
  LOOP
    UPDATE public.booking_requests
    SET status = 'expired',
        responded_at = coalesce(responded_at, clock_timestamp()),
        missed_at = coalesce(missed_at, clock_timestamp())
    WHERE booking_id = v_record.booking_id
      AND status = 'pending';

    UPDATE public.bookings
    SET status = 'expired'
    WHERE id = v_record.booking_id
      AND status = 'requested';

    UPDATE public.payments
    SET refund_required_at = clock_timestamp(),
        refund_reason = 'No professional accepted the paid booking within the 10-minute dispatch window',
        response_message = 'AZUL payment confirmed; refund required because no professional accepted the booking',
        updated_at = clock_timestamp()
    WHERE id = v_record.payment_id
      AND status = 'held'
      AND refund_required_at IS NULL;

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.expire_unaccepted_paid_bookings() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_unaccepted_paid_bookings() TO service_role;

CREATE OR REPLACE FUNCTION public.dispatch_auto_pending_bookings()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_booking record;
  v_total integer := 0;
BEGIN
  FOR v_booking IN
    SELECT b.id
    FROM public.bookings b
    JOIN public.payments p ON p.booking_id = b.id
    WHERE b.assignment_mode = 'auto'
      AND b.status = 'requested'
      AND b.pro_id IS NULL
      AND p.status = 'held'
      AND p.refund_required_at IS NULL
      AND p.held_at > clock_timestamp() - interval '10 minutes'
      AND b.scheduled_start > clock_timestamp() - interval '10 minutes'
      AND NOT EXISTS (
        SELECT 1
        FROM public.booking_requests active_request
        WHERE active_request.booking_id = b.id
          AND active_request.status = 'pending'
          AND active_request.expires_at > clock_timestamp()
      )
    ORDER BY b.created_at
    LIMIT 100
  LOOP
    BEGIN
      v_total := v_total + public.dispatch_auto_booking(v_booking.id);
    EXCEPTION WHEN OTHERS THEN
      CONTINUE;
    END;
  END LOOP;

  RETURN v_total;
END;
$function$;

REVOKE ALL ON FUNCTION public.dispatch_auto_pending_bookings() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dispatch_auto_pending_bookings() TO service_role;

REVOKE ALL ON FUNCTION public.expire_unpaid_booking_checkouts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_unpaid_booking_checkouts() TO service_role;

DO $schedule$
DECLARE
  v_job_id bigint;
BEGIN
  FOR v_job_id IN
    SELECT jobid
    FROM cron.job
    WHERE jobname IN (
      'klipp-expire-unpaid-booking-checkouts',
      'klipp-dispatch-auto-pending-bookings',
      'klipp-expire-unaccepted-paid-bookings'
    )
  LOOP
    PERFORM cron.unschedule(v_job_id);
  END LOOP;

  PERFORM cron.schedule(
    'klipp-expire-unpaid-booking-checkouts',
    '* * * * *',
    'SELECT public.expire_unpaid_booking_checkouts();'
  );
  PERFORM cron.schedule(
    'klipp-dispatch-auto-pending-bookings',
    '* * * * *',
    'SELECT public.dispatch_auto_pending_bookings();'
  );
  PERFORM cron.schedule(
    'klipp-expire-unaccepted-paid-bookings',
    '* * * * *',
    'SELECT public.expire_unaccepted_paid_bookings();'
  );
END;
$schedule$;
