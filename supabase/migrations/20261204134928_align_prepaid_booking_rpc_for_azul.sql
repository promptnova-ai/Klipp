CREATE OR REPLACE FUNCTION public.get_auto_service_price_estimate_v2(
  p_service_type_id integer,
  p_pricing_tier_id integer,
  p_lat double precision,
  p_lng double precision
)
RETURNS TABLE(
  min_price_dop numeric,
  max_price_dop numeric,
  max_est_minutes integer,
  professional_count integer
)
LANGUAGE plpgsql
STABLE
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
     OR p_lng IS NULL OR p_lng NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION 'invalid service location';
  END IF;

  v_point := extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography;

  RETURN QUERY
  SELECT
    min(CASE WHEN p_pricing_tier_id IS NULL THEN ps.base_price_dop ELSE tp.price_dop END)::numeric,
    max(CASE WHEN p_pricing_tier_id IS NULL THEN ps.base_price_dop ELSE tp.price_dop END)::numeric,
    max(CASE WHEN p_pricing_tier_id IS NULL THEN ps.est_minutes ELSE tp.est_minutes END)::integer,
    count(DISTINCT pp.user_id)::integer
  FROM public.pro_profiles pp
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
    AND extensions.st_dwithin(
      extensions.st_setsrid(
        extensions.st_makepoint(pp.service_area_longitude, pp.service_area_latitude), 4326
      )::extensions.geography,
      v_point,
      pp.service_area_radius_m
    )
    AND (p_pricing_tier_id IS NULL OR tp.price_dop IS NOT NULL);
END;
$function$;

REVOKE ALL ON FUNCTION public.get_auto_service_price_estimate_v2(integer, integer, double precision, double precision) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_auto_service_price_estimate_v2(integer, integer, double precision, double precision) TO authenticated, service_role;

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
  v_auto_quote record;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;
  IF p_mode = 'auto' THEN
    IF p_pro_id IS NOT NULL THEN
      RAISE EXCEPTION 'automatic assignment cannot target one professional';
    END IF;
    SELECT *
    INTO v_auto_quote
    FROM public.get_auto_service_price_estimate_v2(
      p_service_type_id, p_pricing_tier_id, p_lat, p_lng
    );
    IF v_auto_quote.professional_count IS NULL OR v_auto_quote.professional_count = 0 THEN
      RAISE EXCEPTION 'no verified professional with a published price covers this location';
    END IF;
    IF p_expected_price_dop IS DISTINCT FROM v_auto_quote.min_price_dop
       OR p_expected_est_minutes IS DISTINCT FROM v_auto_quote.max_est_minutes THEN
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
