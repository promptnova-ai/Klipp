import { createClient } from 'npm:@supabase/supabase-js@2';
import {
  cleanProviderText,
  createAzulResponseHash,
  escapeHtml,
  fromMinorUnits,
  verifyHexHash,
  type AzulResponseFields,
} from '../_shared/azul.ts';

function response(status: number, message: string): Response {
  return new Response(message, {
    status,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store, private',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function jsonResponse(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, private',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function redirectResult(paymentId: string, status: string, platform: 'web' | 'native'): Response {
  const configured = Deno.env.get('KLIPP_PAYMENT_RETURN_URL')?.trim();
  if (platform === 'native') {
    const deepLink = 'klipp://payments/azul-return?paymentId=' + encodeURIComponent(paymentId) + '&status=' + encodeURIComponent(status);
    return Response.redirect(deepLink, 303);
  }
  if (configured) {
    try {
      const target = new URL(configured);
      if (target.protocol !== 'https:' && target.protocol !== 'klipp:') {
        return response(503, 'Payment return URL must use HTTPS or the Klipp app scheme.');
      }
      target.searchParams.set('paymentId', paymentId);
      target.searchParams.set('status', status);
      return Response.redirect(target.toString(), 303);
    } catch {
      return response(503, 'Payment return URL is invalid.');
    }
  }

  const deepLink = 'klipp://payments/azul-return?paymentId='
    + encodeURIComponent(paymentId) + '&status=' + encodeURIComponent(status);
  const page = '<!doctype html><html lang="es"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width, initial-scale=1">'
    + '<meta name="color-scheme" content="dark"><title>Volver a Klipp</title></head>'
    + '<body style="margin:0;background:#0A0A0B;color:#F4F4F5;font:16px system-ui;display:grid;min-height:100vh;place-items:center">'
    + '<main style="max-width:460px;margin:24px;padding:28px;border:1px solid #3F3F46;border-radius:20px;background:#18181B">'
    + '<h1>Operación procesada</h1><p style="color:#D4D4D8">Vuelve a Klipp para consultar el estado actualizado de tu reserva.</p>'
    + '<a style="display:inline-block;padding:13px 18px;border-radius:12px;background:#EAB308;color:#0A0A0B;font-weight:700;text-decoration:none" href="'
    + escapeHtml(deepLink) + '">Volver a Klipp</a></main></body></html>';
  return new Response(page, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store, private',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
    },
  });
}

async function readParameters(request: Request): Promise<URLSearchParams> {
  const params = new URLSearchParams(new URL(request.url).searchParams);
  if (request.method !== 'POST') return params;
  const contentType = request.headers.get('Content-Type') ?? '';
  if (contentType.includes('application/x-www-form-urlencoded')) {
    const body = new URLSearchParams(await request.text());
    for (const [key, value] of body) params.set(key, value);
  } else if (contentType.includes('multipart/form-data')) {
    const body = await request.formData();
    for (const [key, value] of body.entries()) {
      if (typeof value === 'string') params.set(key, value);
    }
  }
  return params;
}

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method !== 'GET' && request.method !== 'POST') {
    return response(405, 'Method not allowed');
  }

  const authKey = Deno.env.get('AZUL_AUTH_KEY')?.trim();
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!authKey || !supabaseUrl || !serviceRoleKey) {
    return response(503, 'AZUL return handler is not configured.');
  }

  const params = await readParameters(request);
  const paymentId = params.get('paymentId') ?? '';
  const flow = params.get('flow') ?? 'approved';
  const platformValue = params.get('platform') ?? 'native';
  const callbackMode = params.get('callbackMode') ?? 'browser';
  if (!/^[0-9a-f-]{36}$/i.test(paymentId)) return response(400, 'Invalid payment reference.');
  if (platformValue !== 'web' && platformValue !== 'native') return response(400, 'Invalid return platform.');
  if (callbackMode !== 'browser' && callbackMode !== 'server') return response(400, 'Invalid callback mode.');
  if (!['approved', 'declined', 'cancelled', 'post', 'void'].includes(flow)) return response(400, 'Invalid AZUL transaction flow.');
  if (callbackMode === 'server' && flow !== 'post' && flow !== 'void') return response(400, 'Invalid server callback flow.');
  const platform = platformValue as 'web' | 'native';

  const receivedHash = params.get('AuthHash') ?? params.get('AUTHHASH') ?? '';
  // CancelUrl is a browser navigation, not a signed financial result.
  if (!receivedHash) {
    if (callbackMode === 'server') return jsonResponse(409, { success: false, status: 'unsigned_callback' });
    return redirectResult(paymentId, 'cancelled', platform);
  }

  const fields: AzulResponseFields = {
    orderNumber: params.get('OrderNumber') ?? '',
    amount: params.get('Amount') ?? '',
    authorizationCode: params.get('AuthorizationCode') ?? '',
    dateTime: params.get('DateTime') ?? '',
    responseCode: params.get('ResponseCode') ?? '',
    isoCode: params.get('IsoCode') ?? params.get('ISOCode') ?? '',
    responseMessage: params.get('ResponseMessage') ?? '',
    errorDescription: params.get('ErrorDescription') ?? '',
    rrn: params.get('RRN') ?? '',
  };

  if (!fields.orderNumber || !/^[0-9]+$/.test(fields.amount) || !fields.isoCode) {
    return callbackMode === 'server'
      ? jsonResponse(400, { success: false, error: 'incomplete_azul_response' })
      : response(400, 'AZUL response is incomplete.');
  }

  const expectedHash = await createAzulResponseHash(fields, authKey);
  if (!verifyHexHash(receivedHash, expectedHash)) {
    return callbackMode === 'server'
      ? jsonResponse(400, { success: false, error: 'invalid_azul_signature' })
      : response(400, 'AZUL response signature is invalid.');
  }

  let amountDop: number;
  try {
    amountDop = fromMinorUnits(fields.amount);
  } catch {
    return callbackMode === 'server'
      ? jsonResponse(400, { success: false, error: 'invalid_azul_amount' })
      : response(400, 'AZUL response amount is invalid.');
  }

  const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: payment, error: paymentError } = await serviceClient
    .from('payments')
    .select('id, provider_order_number, azul_order_id, status, response_code, provider_amount_dop')
    .eq('id', paymentId)
    .eq('provider', 'azul')
    .eq('provider_order_number', fields.orderNumber)
    .maybeSingle();

  if (paymentError || !payment) {
    return callbackMode === 'server'
      ? jsonResponse(404, { success: false, error: 'payment_not_found' })
      : response(404, 'AZUL payment attempt was not found.');
  }

  let finalizeError: { message: string } | null = null;
  if (flow === 'post') {
    const result = await serviceClient.rpc('finalize_azul_post', {
      p_payment_id: payment.id,
      p_provider_order_number: fields.orderNumber,
      p_azul_order_id: payment.azul_order_id,
      p_amount_dop: amountDop,
      p_response_code: fields.isoCode,
      p_authorization_code: fields.authorizationCode || null,
      p_rrn: fields.rrn || null,
      p_auth_hash_verified: true,
    });
    finalizeError = result.error;
  } else if (flow === 'void') {
    const result = await serviceClient.rpc('finalize_azul_void', {
      p_payment_id: payment.id,
      p_provider_order_number: fields.orderNumber,
      p_azul_order_id: payment.azul_order_id,
      p_amount_dop: amountDop,
      p_response_code: fields.isoCode,
      p_authorization_code: fields.authorizationCode || null,
      p_rrn: fields.rrn || null,
      p_auth_hash_verified: true,
    });
    finalizeError = result.error;
  } else {
    const azulOrderId = params.get('AzulOrderId') ?? params.get('AzulOrderID') ?? '';
    const result = await serviceClient.rpc('finalize_azul_payment_attempt', {
      p_payment_id: payment.id,
      p_provider_order_number: fields.orderNumber,
      p_amount_dop: amountDop,
      p_response_code: fields.isoCode,
      p_authorization_code: fields.authorizationCode || null,
      p_rrn: fields.rrn || null,
      p_auth_hash_verified: true,
      p_azul_order_id: azulOrderId || null,
    });
    finalizeError = result.error;
  }

  if (finalizeError) {
    const { data: current } = await serviceClient
      .from('payments')
      .select('status, response_code, provider_amount_dop, azul_order_id, captured_at, voided_at')
      .eq('id', payment.id)
      .eq('provider', 'azul')
      .maybeSingle();

    const duplicate = flow === 'post'
      ? current?.status === 'released' && Boolean(current.captured_at)
      : flow === 'void'
        ? current?.status === 'voided' && Boolean(current.voided_at)
        : current?.status === (fields.isoCode === '00' ? 'held' : 'failed')
          && current?.response_code === fields.isoCode
          && Number(current?.provider_amount_dop) === amountDop
          && (flow !== 'approved' || current?.azul_order_id === (params.get('AzulOrderId') ?? params.get('AzulOrderID') ?? null));
    if (!duplicate) {
      return callbackMode === 'server'
        ? jsonResponse(409, { success: false, error: 'azul_result_not_finalized' })
        : response(409, 'AZUL payment result could not be finalized; contact Klipp support.');
    }
  }

  const { data: finalPayment, error: finalPaymentError } = await serviceClient
    .from('payments')
    .select('status, void_required_at, refund_required_at, reconciliation_required_at, captured_at, voided_at')
    .eq('id', payment.id)
    .eq('provider', 'azul')
    .maybeSingle();

  if (finalPaymentError || !finalPayment) {
    return callbackMode === 'server'
      ? jsonResponse(500, { success: false, error: 'payment_status_unavailable' })
      : response(500, 'Payment status could not be read after finalization.');
  }

  const providerMessage = cleanProviderText(
    [fields.responseMessage, fields.errorDescription, fields.responseCode].filter(Boolean).join(' — '),
  );
  if (providerMessage && !finalPayment.reconciliation_required_at && !finalPayment.void_required_at && !finalPayment.refund_required_at) {
    await serviceClient
      .from('payments')
      .update({ response_message: providerMessage })
      .eq('id', payment.id)
      .eq('provider', 'azul');
  }

  let resultStatus = 'pending';
  if (finalPayment.status === 'failed') resultStatus = 'failed';
  else if (finalPayment.status === 'voided' || finalPayment.voided_at) resultStatus = 'voided';
  else if (finalPayment.refund_required_at) resultStatus = 'refund_required';
  else if (finalPayment.void_required_at) resultStatus = 'void_required';
  else if (finalPayment.reconciliation_required_at) resultStatus = 'review_required';
  else if (finalPayment.status === 'held') resultStatus = 'authorized';
  else if (finalPayment.status === 'released' && finalPayment.captured_at) resultStatus = 'paid';

  if (callbackMode === 'server') {
    return jsonResponse(200, {
      success: resultStatus === (flow === 'post' ? 'paid' : 'voided'),
      status: resultStatus,
      paymentId: payment.id,
    });
  }

  return redirectResult(payment.id, resultStatus, platform);
});
