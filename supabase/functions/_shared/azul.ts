export type AzulRequestFields = {
  merchantId: string;
  merchantName: string;
  merchantType: string;
  currencyCode: string;
  orderNumber: string;
  amount: string;
  itbis: string;
  approvedUrl: string;
  declinedUrl: string;
  cancelUrl: string;
};

export type AzulResponseFields = {
  orderNumber: string;
  amount: string;
  authorizationCode: string;
  dateTime: string;
  responseCode: string;
  isoCode: string;
  responseMessage: string;
  errorDescription: string;
  rrn: string;
};

/** AZUL's manual specifies UTF-16LE (Unicode) for the concatenated AuthHash payload. */
export function encodeUtf16Le(value: string): Uint8Array {
  const bytes = new Uint8Array(value.length * 2);
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    bytes[index * 2] = code & 0xff;
    bytes[index * 2 + 1] = code >>> 8;
  }
  return bytes;
}

export async function hmacSha512Hex(authKey: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(authKey),
    { name: 'HMAC', hash: 'SHA-512' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, encodeUtf16Le(message));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function createAzulRequestHash(fields: AzulRequestFields, authKey: string): Promise<string> {
  const message = [
    fields.merchantId,
    fields.merchantName,
    fields.merchantType,
    fields.currencyCode,
    fields.orderNumber,
    fields.amount,
    fields.itbis,
    fields.approvedUrl,
    fields.declinedUrl,
    fields.cancelUrl,
    '0', '', '',
    '0', '', '',
    authKey,
  ].join('');
  return hmacSha512Hex(authKey, message);
}

/**
 * HOLD request hash follows the Payment Page HOLD field table order.
 * AZUL marks TrxType and the custom fields as hash inputs.
 */
export async function createAzulHoldRequestHash(fields: AzulRequestFields, authKey: string): Promise<string> {
  const message = [
    fields.merchantId,
    fields.merchantName,
    fields.orderNumber,
    'HOLD',
    fields.merchantType,
    fields.currencyCode,
    fields.amount,
    fields.itbis,
    fields.approvedUrl,
    fields.declinedUrl,
    fields.cancelUrl,
    '0', '', '',
    '0', '', '',
    authKey,
  ].join('');
  return hmacSha512Hex(authKey, message);
}

export type AzulPostVoidRequestFields = AzulRequestFields & {
  trxType: 'POST' | 'VOID';
  azulOrderId: string;
};

/**
 * POST/VOID request hash follows the Payment Page POST/VOID field table order.
 * Certification with the merchant's AZUL test credentials remains mandatory.
 */
export async function createAzulPostVoidRequestHash(fields: AzulPostVoidRequestFields, authKey: string): Promise<string> {
  const message = [
    fields.merchantId,
    fields.orderNumber,
    fields.merchantName,
    fields.trxType,
    fields.merchantType,
    fields.currencyCode,
    fields.azulOrderId,
    fields.amount,
    fields.itbis,
    fields.approvedUrl,
    fields.declinedUrl,
    fields.cancelUrl,
    '0', '', '',
    '0', '', '',
    authKey,
  ].join('');
  return hmacSha512Hex(authKey, message);
}

export async function createAzulResponseHash(fields: AzulResponseFields, authKey: string): Promise<string> {
  const message = [
    fields.orderNumber,
    fields.amount,
    fields.authorizationCode,
    fields.dateTime,
    fields.responseCode,
    fields.isoCode,
    fields.responseMessage,
    fields.errorDescription,
    fields.rrn,
    authKey,
  ].join('');
  return hmacSha512Hex(authKey, message);
}

export function verifyHexHash(received: string, expected: string): boolean {
  const left = received.trim().toLowerCase();
  const right = expected.trim().toLowerCase();
  if (!/^[0-9a-f]{128}$/.test(left) || !/^[0-9a-f]{128}$/.test(right)) return false;
  let difference = 0;
  for (let index = 0; index < right.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

/** Convert a DOP decimal amount to the integer format required by AZUL. */
export function toMinorUnits(value: number | string): string {
  const amount = String(value).trim();
  const match = /^(0|[1-9][0-9]*)(?:\.([0-9]{1,2}))?$/.exec(amount);
  if (!match) throw new Error('Invalid DOP amount; expected at most two decimal places');
  const whole = BigInt(match[1]);
  const fraction = BigInt((match[2] ?? '').padEnd(2, '0'));
  const minor = whole * 100n + fraction;
  if (minor <= 0n || minor > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error('DOP amount is outside the supported range');
  }
  return minor.toString();
}

export function fromMinorUnits(value: string): number {
  if (!/^[0-9]+$/.test(value)) throw new Error('Invalid AZUL amount');
  const minor = BigInt(value);
  if (minor > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('AZUL amount is outside the supported range');
  return Number(minor) / 100;
}

/** Calculates the ITBIS portion of a tax-inclusive total using integer arithmetic. */
export function calculateItbisMinorUnits(totalMinor: string, rateBasisPoints: number): string {
  if (!/^[0-9]+$/.test(totalMinor)) throw new Error('Invalid total amount');
  if (!Number.isInteger(rateBasisPoints) || rateBasisPoints < 0 || rateBasisPoints > 10000) {
    throw new Error('Invalid ITBIS rate in basis points');
  }
  const total = BigInt(totalMinor);
  const rate = BigInt(rateBasisPoints);
  const denominator = 10000n + rate;
  const tax = (total * rate + denominator / 2n) / denominator;
  return tax.toString();
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character] ?? character);
}

export function requireHttpsUrl(value: string, fieldName: string): string {
  const parsed = new URL(value);
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    throw new Error(`${fieldName} must be a valid HTTPS URL`);
  }
  return parsed.toString();
}

export function appendPaymentId(url: string, paymentId: string, flow: string, platform: 'web' | 'native', callbackMode: 'browser' | 'server' = 'browser'): string {
  const parsed = new URL(requireHttpsUrl(url, 'AZUL return URL'));
  parsed.searchParams.set('paymentId', paymentId);
  parsed.searchParams.set('flow', flow);
  parsed.searchParams.set('platform', platform);
  parsed.searchParams.set('callbackMode', callbackMode);
  return parsed.toString();
}

export function getAzulPaymentPageUrl(environment: string): string {
  if (environment === 'test') return 'https://pruebas.azul.com.do/PaymentPage/';
  if (environment === 'production') return 'https://pagos.azul.com.do/PaymentPage/Default.aspx';
  throw new Error('AZUL_ENV must be test or production');
}

export function cleanProviderText(value: string, maxLength = 500): string {
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

export type AzulConfig = {
  environment: 'test' | 'production';
  merchantId: string;
  merchantName: string;
  merchantType: string;
  currencyCode: string;
  authKey: string;
  itbisRateBps: number;
  paymentPageUrl: string;
  approvedUrl: string;
  declinedUrl: string;
  cancelUrl: string;
};

export function loadAzulConfig(readEnv: (name: string) => string | undefined): AzulConfig {
  const required = (name: string): string => {
    const value = readEnv(name)?.trim();
    if (!value) throw new Error('Missing required AZUL configuration: ' + name);
    return value;
  };

  const environment = required('AZUL_ENV');
  if (environment !== 'test' && environment !== 'production') {
    throw new Error('AZUL_ENV must be test or production');
  }

  const merchantId = required('AZUL_MERCHANT_ID');
  if (!/^[A-Za-z0-9]{4,32}$/.test(merchantId)) {
    throw new Error('AZUL_MERCHANT_ID has an invalid format');
  }

  const merchantName = cleanProviderText(required('AZUL_MERCHANT_NAME'), 80);
  const merchantType = cleanProviderText(required('AZUL_MERCHANT_TYPE'), 40);
  const currencyCode = required('AZUL_CURRENCY_CODE');
  const authKey = required('AZUL_AUTH_KEY');
  const rateText = required('AZUL_ITBIS_RATE_BPS');
  const itbisRateBps = Number(rateText);

  if (!merchantName || !merchantType || currencyCode.length > 12) {
    throw new Error('AZUL merchant name, type or currency code is invalid');
  }
  if (!Number.isInteger(itbisRateBps) || itbisRateBps < 0 || itbisRateBps > 10000) {
    throw new Error('AZUL_ITBIS_RATE_BPS must be an integer between 0 and 10000');
  }
  if (required('AZUL_PRICE_INCLUDES_ITBIS') !== 'true') {
    throw new Error('AZUL_PRICE_INCLUDES_ITBIS must be true; booking totals are tax-inclusive');
  }

  const approvedUrl = requireHttpsUrl(required('AZUL_APPROVED_URL'), 'AZUL_APPROVED_URL');
  const declinedUrl = requireHttpsUrl(required('AZUL_DECLINED_URL'), 'AZUL_DECLINED_URL');
  const cancelUrl = requireHttpsUrl(required('AZUL_CANCEL_URL'), 'AZUL_CANCEL_URL');
  const callbackOrigin = new URL(approvedUrl).origin;
  if (new URL(declinedUrl).origin !== callbackOrigin || new URL(cancelUrl).origin !== callbackOrigin) {
    throw new Error('AZUL approved, declined and cancel URLs must use the same registered HTTPS origin');
  }

  return {
    environment,
    merchantId,
    merchantName,
    merchantType,
    currencyCode,
    authKey,
    itbisRateBps,
    paymentPageUrl: getAzulPaymentPageUrl(environment),
    approvedUrl,
    declinedUrl,
    cancelUrl,
  };
}
