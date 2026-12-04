import { createClient } from 'npm:@supabase/supabase-js@2';
import {
  loadAzulConfig,
  sha256Hex,
} from '../_shared/azul.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json; charset=utf-8',
};

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

function randomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function isUuid(value: unknown): value is string {
  return typeof value === 'string'
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return json(405, { error: 'method_not_allowed' });

  const authorization = request.headers.get('Authorization');
  if (!authorization?.startsWith('Bearer ')) return json(401, { error: 'authentication_required' });

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return json(503, { error: 'payment_service_not_configured' });
  }

  try {
    loadAzulConfig((name) => Deno.env.get(name));
  } catch {
    return json(503, { error: 'azul_payment_configuration_incomplete' });
  }

  let payload: { bookingId?: unknown; idempotencyKey?: unknown; platform?: unknown };
  try {
    payload = await request.json();
  } catch {
    return json(400, { error: 'invalid_request_body' });
  }

  if (!isUuid(payload.bookingId)) return json(400, { error: 'invalid_booking_id' });
  const platform = payload.platform === 'web' ? 'web' : payload.platform === 'native' || payload.platform === undefined ? 'native' : null;
  if (!platform) return json(400, { error: 'invalid_payment_return_platform' });
  if (payload.idempotencyKey !== undefined
    && (typeof payload.idempotencyKey !== 'string'
      || payload.idempotencyKey.length < 16
      || payload.idempotencyKey.length > 128)) {
    return json(400, { error: 'invalid_idempotency_key' });
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData.user) return json(401, { error: 'invalid_session' });

  const { data: booking, error: bookingError } = await userClient
    .from('bookings')
    .select('id, status, price_dop, payment_due_at')
    .eq('id', payload.bookingId)
    .eq('client_id', userData.user.id)
    .maybeSingle();

  if (bookingError || !booking) return json(404, { error: 'booking_not_found' });
  if (booking.status !== 'payment_pending') return json(409, { error: 'booking_not_payable' });
  if (!booking.payment_due_at || new Date(booking.payment_due_at).getTime() <= Date.now()) {
    return json(409, { error: 'booking_payment_window_expired' });
  }

  const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const idempotencyKey = typeof payload.idempotencyKey === 'string'
    ? payload.idempotencyKey
    : crypto.randomUUID();
  const providerOrderNumber = 'KL' + crypto.randomUUID().replaceAll('-', '').toUpperCase();

  const { data: attemptData, error: attemptError } = await serviceClient.rpc(
    'create_booking_payment_attempt',
    {
      p_booking_id: booking.id,
      p_provider_order_number: providerOrderNumber,
      p_idempotency_key: idempotencyKey,
    },
  );

  if (attemptError) {
    const message = attemptError.message ?? '';
    const status = /expired|not awaiting|already been opened|different payment|another payment provider|not pending/i.test(message)
      ? 409
      : 500;
    return json(status, { error: status === 409 ? 'payment_attempt_not_available' : 'payment_attempt_creation_failed' });
  }

  const attempt = Array.isArray(attemptData) ? attemptData[0] : attemptData;
  if (!attempt?.payment_id || !attempt.checkout_expires_at) {
    return json(500, { error: 'payment_attempt_creation_failed' });
  }

  const sessionToken = randomHex(32);
  const sessionHash = await sha256Hex(sessionToken);
  const sessionExpiry = new Date(Math.min(
    new Date(attempt.checkout_expires_at).getTime(),
    Date.now() + 3 * 60 * 1000,
  ));
  if (sessionExpiry.getTime() <= Date.now()) return json(409, { error: 'checkout_session_expired' });

  const { error: sessionError } = await serviceClient.rpc('set_azul_checkout_session', {
    p_payment_id: attempt.payment_id,
    p_session_hash: sessionHash,
    p_expires_at: sessionExpiry.toISOString(),
  });
  if (sessionError) return json(409, { error: 'checkout_session_could_not_be_created' });

  const checkoutUrl = supabaseUrl.replace(/\/$/, '')
    + '/functions/v1/azul-checkout?paymentId='
    + encodeURIComponent(attempt.payment_id)
    + '&token='
    + encodeURIComponent(sessionToken)
    + '&platform='
    + platform;

  return json(200, {
    paymentId: attempt.payment_id,
    checkoutUrl,
    expiresAt: sessionExpiry.toISOString(),
    amountDop: attempt.amount_dop,
    currency: 'DOP',
  });
});
