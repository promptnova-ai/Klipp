import { createClient } from 'npm:@supabase/supabase-js@2';
import {
  appendPaymentId,
  calculateItbisMinorUnits,
  createAzulHoldRequestHash,
  escapeHtml,
  loadAzulConfig,
  sha256Hex,
  toMinorUnits,
} from '../_shared/azul.ts';

function html(status: number, title: string, message: string): Response {
  const body = '<!doctype html><html lang="es"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width, initial-scale=1">'
    + '<meta name="color-scheme" content="dark"><title>' + escapeHtml(title) + '</title>'
    + '</head><body style="margin:0;background:#0A0A0B;color:#F4F4F5;font:16px system-ui;display:grid;min-height:100vh;place-items:center">'
    + '<main style="max-width:460px;margin:24px;padding:28px;border:1px solid #3F3F46;border-radius:20px;background:#18181B">'
    + '<h1 style="font-size:22px">' + escapeHtml(title) + '</h1>'
    + '<p style="line-height:1.6;color:#D4D4D8">' + escapeHtml(message) + '</p>'
    + '</main></body></html>';
  return new Response(body, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store, private',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
    },
  });
}

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method !== 'GET') return html(405, 'Solicitud no válida', 'Abre el enlace de pago desde Klipp.');
  const url = new URL(request.url);
  const paymentId = url.searchParams.get('paymentId') ?? '';
  const token = url.searchParams.get('token') ?? '';
  const platformValue = url.searchParams.get('platform') ?? 'native';
  if (platformValue !== 'web' && platformValue !== 'native') return html(400, 'Enlace no válido', 'Solicita un nuevo enlace de pago desde Klipp.');
  const platform = platformValue as 'web' | 'native';
  if (!/^[0-9a-f-]{36}$/i.test(paymentId) || !/^[0-9a-f]{64}$/i.test(token)) {
    return html(400, 'Enlace no válido', 'Solicita un nuevo enlace de pago desde Klipp.');
  }

  let config;
  try {
    config = loadAzulConfig((name) => Deno.env.get(name));
  } catch {
    return html(503, 'Pago no disponible', 'Klipp todavía no tiene configurada la pasarela AZUL.');
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    return html(503, 'Pago no disponible', 'No se pudo inicializar el servicio de pagos.');
  }

  const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const sessionHash = await sha256Hex(token);
  const { data: claimData, error: claimError } = await serviceClient.rpc('claim_azul_checkout_session', {
    p_payment_id: paymentId,
    p_session_hash: sessionHash,
  });
  if (claimError) return html(409, 'Enlace caducado', 'Este enlace ya se utilizó o ha caducado. Vuelve a Klipp para consultar el estado del pago.');

  const attempt = Array.isArray(claimData) ? claimData[0] : claimData;
  if (!attempt?.provider_order_number || !attempt.amount_dop || attempt.currency_code !== 'DOP') {
    return html(409, 'Pago no disponible', 'La reserva no tiene un importe o moneda válidos para el cobro.');
  }

  let amount: string;
  let itbis: string;
  try {
    amount = toMinorUnits(attempt.amount_dop);
    itbis = calculateItbisMinorUnits(amount, config.itbisRateBps);
  } catch {
    return html(409, 'Importe no válido', 'No se pudo validar el importe de la reserva.');
  }

  const approvedUrl = appendPaymentId(config.approvedUrl, paymentId, 'approved', platform);
  const declinedUrl = appendPaymentId(config.declinedUrl, paymentId, 'declined', platform);
  const cancelUrl = appendPaymentId(config.cancelUrl, paymentId, 'cancelled', platform);

  const fields = {
    merchantId: config.merchantId,
    merchantName: config.merchantName,
    merchantType: config.merchantType,
    currencyCode: config.currencyCode,
    orderNumber: attempt.provider_order_number,
    amount,
    itbis,
    approvedUrl,
    declinedUrl,
    cancelUrl,
  };
  const authHash = await createAzulHoldRequestHash(fields, config.authKey);

  const hiddenFields: Record<string, string> = {
    MerchantId: config.merchantId,
    MerchantName: config.merchantName,
    MerchantType: config.merchantType,
    CurrencyCode: config.currencyCode,
    OrderNumber: attempt.provider_order_number,
    TrxType: 'HOLD',
    Amount: amount,
    ITBIS: itbis,
    ApprovedUrl: approvedUrl,
    DeclinedUrl: declinedUrl,
    CancelUrl: cancelUrl,
    UseCustomField1: '0',
    CustomField1Label: '',
    CustomField1Value: '',
    UseCustomField2: '0',
    CustomField2Label: '',
    CustomField2Value: '',
    ShowTransactionResult: '1',
    Locale: 'ES',
    AuthHash: authHash,
  };
  const inputs = Object.entries(hiddenFields)
    .map(([name, value]) => '<input type="hidden" name="' + escapeHtml(name) + '" value="' + escapeHtml(value) + '">')
    .join('');

  const paymentOrigin = new URL(config.paymentPageUrl).origin;
  const page = '<!doctype html><html lang="es"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width, initial-scale=1">'
    + '<meta name="referrer" content="no-referrer"><meta name="color-scheme" content="dark">'
    + '<title>Conectando con AZUL</title></head>'
    + '<body style="margin:0;background:#0A0A0B;color:#F4F4F5;font:16px system-ui;display:grid;min-height:100vh;place-items:center">'
    + '<main style="max-width:460px;margin:24px;padding:28px;border:1px solid #3F3F46;border-radius:20px;background:#18181B;text-align:center">'
    + '<h1 style="font-size:22px">Conectando con AZUL</h1>'
    + '<p style="line-height:1.6;color:#D4D4D8">Estamos abriendo la página segura de pago. Klipp no recibe ni almacena los datos de tu tarjeta.</p>'
    + '<form id="azul-payment-form" method="post" action="' + escapeHtml(config.paymentPageUrl) + '">'
    + inputs
    + '<noscript><button type="submit" style="padding:14px 20px;border:0;border-radius:12px;background:#EAB308;color:#0A0A0B;font-weight:700">Continuar a AZUL</button></noscript>'
    + '</form></main>'
    + '<script>history.replaceState(null,"",location.pathname+"?paymentId=' + encodeURIComponent(paymentId) + '");document.getElementById("azul-payment-form").submit();</script>'
    + '</body></html>';

  return new Response(page, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store, private',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; form-action " + paymentOrigin + "; base-uri 'none'; frame-ancestors 'none'",
    },
  });
});
