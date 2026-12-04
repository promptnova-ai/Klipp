import { createClient } from 'npm:@supabase/supabase-js@2';
import {
  appendPaymentId,
  calculateItbisMinorUnits,
  createAzulPostVoidRequestHash,
  loadAzulConfig,
  toMinorUnits,
} from '../_shared/azul.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-notification-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json; charset=utf-8',
};

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Cache-Control': 'no-store, private',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function isUuid(value: unknown): value is string {
  return typeof value === 'string'
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

async function markReconciliation(
  serviceClient: ReturnType<typeof createClient>,
  paymentId: string,
  message: string,
): Promise<void> {
  await serviceClient
    .from('payments')
    .update({
      reconciliation_required_at: new Date().toISOString(),
      response_message: message,
      void_enqueued_at: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', paymentId)
    .eq('provider', 'azul')
    .in('status', ['held', 'released'])
    .is('reconciliation_required_at', null);
}

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return json(405, { error: 'method_not_allowed' });

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return json(503, { error: 'payment_service_not_configured' });
  }

  let payload: { action?: unknown; paymentId?: unknown };
  try {
    payload = await request.json();
  } catch {
    return json(400, { error: 'invalid_request_body' });
  }
  if ((payload.action !== 'post' && payload.action !== 'void') || !isUuid(payload.paymentId)) {
    return json(400, { error: 'invalid_transaction_request' });
  }
  const action = payload.action;
  const paymentId = payload.paymentId;

  const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const suppliedCronSecret = request.headers.get('x-notification-cron-secret');
  let isCron = false;
  if (suppliedCronSecret) {
    const { data: validCronSecret, error: cronSecretError } = await serviceClient.rpc(
      'verify_notification_cron_secret',
      { p_secret: suppliedCronSecret },
    );
    if (cronSecretError || validCronSecret !== true) {
      return json(401, { error: 'invalid_internal_cron_secret' });
    }
    isCron = true;
  }

  let userId: string | null = null;
  if (!isCron) {
    const authorization = request.headers.get('Authorization');
    if (!authorization?.startsWith('Bearer ')) return json(401, { error: 'authentication_required' });
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: userError } = await userClient.auth.getUser();
    if (userError || !userData.user) return json(401, { error: 'invalid_session' });
    userId = userData.user.id;
  }

  let config;
  try {
    config = loadAzulConfig((name) => Deno.env.get(name));
    if (config.currencyCode !== 'DOP') return json(503, { error: 'azul_currency_must_be_dop' });
  } catch {
    return json(503, { error: 'azul_payment_configuration_incomplete' });
  }

  const { data: payment, error: paymentError } = await serviceClient
    .from('payments')
    .select('id, booking_id, provider_order_number, azul_order_id, amount_dop, currency_code, status, held_at, captured_at, void_required_at, void_attempted_at, post_attempted_at, reconciliation_required_at, voided_at')
    .eq('id', paymentId)
    .eq('provider', 'azul')
    .maybeSingle();

  if (paymentError || !payment) return json(404, { error: 'azul_payment_not_found' });

  const { data: booking, error: bookingError } = await serviceClient
    .from('bookings')
    .select('id, client_id, status')
    .eq('id', payment.booking_id)
    .maybeSingle();
  if (bookingError || !booking) return json(404, { error: 'booking_not_found' });

  if (action === 'post') {
    if (isCron || !userId || booking.client_id !== userId) {
      return json(403, { error: 'client_confirmation_required' });
    }
    if (booking.status !== 'completed') return json(409, { error: 'service_not_ready_for_capture' });
    if (payment.status === 'released' && payment.captured_at) {
      return json(200, { success: true, status: 'paid', paymentId });
    }
    if (payment.status !== 'held' || payment.reconciliation_required_at || !payment.azul_order_id) {
      return json(409, { error: 'payment_not_ready_for_capture' });
    }
    if (payment.post_attempted_at) {
      return json(409, { error: 'capture_attempt_requires_reconciliation' });
    }
  } else {
    if (!isCron && (!userId || booking.client_id !== userId)) {
      return json(403, { error: 'booking_owner_required_for_void' });
    }
    if (!['cancelled', 'expired'].includes(booking.status) || !payment.void_required_at) {
      return json(409, { error: 'booking_not_ready_for_void' });
    }
    if (payment.status === 'voided' || payment.voided_at) {
      return json(200, { success: true, status: 'voided', paymentId });
    }
    if (!['held', 'released'].includes(payment.status) || payment.reconciliation_required_at || !payment.azul_order_id) {
      return json(409, { error: 'payment_not_ready_for_void' });
    }
    if (payment.status === 'released' && payment.captured_at
      && new Date(payment.captured_at).getTime() < Date.now() - 20 * 60 * 1000) {
      await serviceClient
        .from('payments')
        .update({
          refund_required_at: new Date().toISOString(),
          void_required_at: null,
          refund_reason: 'AZUL capture is outside the 20-minute VOID window; manual refund required',
          response_message: 'AZUL capture is outside the VOID window; finance must process a refund',
          updated_at: new Date().toISOString(),
        })
        .eq('id', paymentId)
        .eq('provider', 'azul');
      return json(409, { error: 'manual_refund_required' });
    }
    if (payment.void_attempted_at) {
      return json(409, { error: 'void_attempt_requires_reconciliation' });
    }
  }

  const now = new Date().toISOString();
  const claim = action === 'post'
    ? await serviceClient
      .from('payments')
      .update({ post_attempted_at: now, response_message: 'AZUL POST submitted; awaiting signed provider result', updated_at: now })
      .eq('id', paymentId)
      .eq('provider', 'azul')
      .eq('status', 'held')
      .is('post_attempted_at', null)
      .is('reconciliation_required_at', null)
      .select('id')
      .maybeSingle()
    : await serviceClient
      .from('payments')
      .update({ void_attempted_at: now, void_enqueued_at: null, response_message: 'AZUL VOID submitted; awaiting signed provider result', updated_at: now })
      .eq('id', paymentId)
      .eq('provider', 'azul')
      .in('status', ['held', 'released'])
      .not('void_required_at', 'is', null)
      .is('void_attempted_at', null)
      .is('reconciliation_required_at', null)
      .select('id')
      .maybeSingle();

  if (claim.error || !claim.data) {
    return json(409, { error: action === 'post' ? 'capture_already_claimed' : 'void_already_claimed' });
  }

  let amount: string;
  let itbis: string;
  try {
    amount = toMinorUnits(payment.amount_dop);
    itbis = calculateItbisMinorUnits(amount, config.itbisRateBps);
  } catch {
    await markReconciliation(serviceClient, paymentId, 'AZUL transaction could not be formatted; manual reconciliation required');
    return json(500, { error: 'invalid_payment_amount' });
  }

  const flow = action === 'post' ? 'post' : 'void';
  const fields = {
    merchantId: config.merchantId,
    merchantName: config.merchantName,
    merchantType: config.merchantType,
    currencyCode: config.currencyCode,
    orderNumber: payment.provider_order_number,
    amount,
    itbis,
    approvedUrl: appendPaymentId(config.approvedUrl, paymentId, flow, 'native', 'server'),
    declinedUrl: appendPaymentId(config.declinedUrl, paymentId, flow, 'native', 'server'),
    cancelUrl: appendPaymentId(config.cancelUrl, paymentId, flow, 'native', 'server'),
    trxType: action.toUpperCase() as 'POST' | 'VOID',
    azulOrderId: payment.azul_order_id,
  };

  let authHash: string;
  try {
    authHash = await createAzulPostVoidRequestHash(fields, config.authKey);
  } catch {
    await markReconciliation(serviceClient, paymentId, 'AZUL transaction signature could not be generated; manual reconciliation required');
    return json(500, { error: 'azul_signature_generation_failed' });
  }

  const formFields: Record<string, string> = {
    MerchantId: fields.merchantId,
    OrderNumber: fields.orderNumber,
    MerchantName: fields.merchantName,
    TrxType: fields.trxType,
    MerchantType: fields.merchantType,
    CurrencyCode: fields.currencyCode,
    AzulOrderId: fields.azulOrderId,
    Amount: fields.amount,
    ITBIS: fields.itbis,
    ApprovedUrl: fields.approvedUrl,
    DeclinedUrl: fields.declinedUrl,
    CancelUrl: fields.cancelUrl,
    UseCustomField1: '0',
    CustomField1Label: '',
    CustomField1Value: '',
    UseCustomField2: '0',
    CustomField2Label: '',
    CustomField2Value: '',
    AuthHash: authHash,
  };

  try {
    const providerResponse = await fetch(config.paymentPageUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Accept': 'application/json, text/html;q=0.9, */*;q=0.8',
      },
      body: new URLSearchParams(formFields).toString(),
      redirect: 'follow',
      signal: AbortSignal.timeout(30000),
    });
    const responseText = await providerResponse.text();
    let callback: { success?: boolean; status?: string; paymentId?: string; error?: string } | null = null;
    try {
      callback = JSON.parse(responseText);
    } catch {
      callback = null;
    }

    const expectedStatus = action === 'post' ? 'paid' : 'voided';
    if (!providerResponse.ok || !callback || callback.paymentId !== paymentId || callback.status !== expectedStatus || callback.success !== true) {
      await markReconciliation(
        serviceClient,
        paymentId,
        'AZUL ' + action.toUpperCase() + ' result could not be confirmed by a signed callback; manual reconciliation required',
      );
      return json(409, { error: action === 'post' ? 'capture_result_unconfirmed' : 'void_result_unconfirmed' });
    }

    return json(200, { success: true, status: callback.status, paymentId });
  } catch {
    await markReconciliation(
      serviceClient,
      paymentId,
      'AZUL ' + action.toUpperCase() + ' request outcome is unknown; do not retry before provider reconciliation',
    );
    return json(502, { error: action === 'post' ? 'capture_outcome_unknown' : 'void_outcome_unknown' });
  }
});
