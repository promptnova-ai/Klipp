import {
  calculateItbisMinorUnits,
  createAzulRequestHash,
  createAzulHoldRequestHash,
  createAzulPostVoidRequestHash,
  createAzulResponseHash,
  encodeUtf16Le,
  escapeHtml,
  fromMinorUnits,
  getAzulPaymentPageUrl,
  toMinorUnits,
  verifyHexHash,
} from './azul.ts';

Deno.test('encodes AZUL AuthHash payload as UTF-16LE', () => {
  const bytes = encodeUtf16Le('AB');
  if (Array.from(bytes).join(',') !== '65,0,66,0') {
    throw new Error('UTF-16LE encoding did not match the expected byte order');
  }
});

Deno.test('converts DOP amounts to AZUL minor-unit strings', () => {
  if (toMinorUnits('17483.21') !== '1748321') throw new Error('Incorrect DOP minor-unit conversion');
  if (toMinorUnits('10') !== '1000') throw new Error('Whole amounts must include two decimal places');
  if (fromMinorUnits('1748321') !== 17483.21) throw new Error('Incorrect minor-unit conversion');
});

Deno.test('rejects malformed or over-precise DOP amounts', () => {
  for (const value of ['1.234', '-1.00', '1,00', '0.00', '']) {
    let rejected = false;
    try { toMinorUnits(value); } catch { rejected = true; }
    if (!rejected) throw new Error(`Expected amount to be rejected: ${value}`);
  }
});

Deno.test('calculates tax-inclusive ITBIS without floating-point drift', () => {
  if (calculateItbisMinorUnits('11800', 1800) !== '1800') throw new Error('18% ITBIS calculation failed');
  if (calculateItbisMinorUnits('11800', 0) !== '0') throw new Error('Zero-rate ITBIS calculation failed');
});

Deno.test('creates and verifies request AuthHash', async () => {
  const fields = {
    merchantId: '1234567890',
    merchantName: 'Klipp',
    merchantType: 'ECommerce',
    currencyCode: 'DOP',
    orderNumber: 'KL1234567890ABCDEF',
    amount: '10000',
    itbis: '1525',
    approvedUrl: 'https://payments.example.do/azul/return?flow=approved',
    declinedUrl: 'https://payments.example.do/azul/return?flow=declined',
    cancelUrl: 'https://payments.example.do/azul/return?flow=cancelled',
  };
  const hash = await createAzulRequestHash(fields, 'test-auth-key');
  if (hash.length !== 128) throw new Error('AuthHash must be 512-bit hexadecimal');
  if (!verifyHexHash(hash.toUpperCase(), hash)) throw new Error('Valid AuthHash was rejected');
  const altered = await createAzulRequestHash({ ...fields, amount: '10001' }, 'test-auth-key');
  if (verifyHexHash(hash, altered)) throw new Error('Altered request fields must invalidate AuthHash');
});

Deno.test('creates HOLD AuthHash with TrxType in the documented field order', async () => {
  const fields = {
    merchantId: '1234567890',
    merchantName: 'Klipp',
    merchantType: 'ECommerce',
    currencyCode: 'DOP',
    orderNumber: 'KL1234567890ABCDEF',
    amount: '10000',
    itbis: '1525',
    approvedUrl: 'https://payments.example.do/azul/return?flow=approved',
    declinedUrl: 'https://payments.example.do/azul/return?flow=declined',
    cancelUrl: 'https://payments.example.do/azul/return?flow=cancelled',
  };
  const hash = await createAzulHoldRequestHash(fields, 'test-auth-key');
  if (hash.length !== 128) throw new Error('HOLD AuthHash must be 512-bit hexadecimal');
  const altered = await createAzulHoldRequestHash({ ...fields, orderNumber: 'KL1234567890ABCDF0' }, 'test-auth-key');
  if (verifyHexHash(hash, altered)) throw new Error('HOLD AuthHash must bind the order number');
});

Deno.test('creates POST and VOID AuthHash with AzulOrderId and TrxType', async () => {
  const base = {
    merchantId: '1234567890',
    merchantName: 'Klipp',
    merchantType: 'ECommerce',
    currencyCode: 'DOP',
    orderNumber: 'KL1234567890ABCDEF',
    amount: '10000',
    itbis: '1525',
    approvedUrl: 'https://payments.example.do/azul/return?flow=post',
    declinedUrl: 'https://payments.example.do/azul/return?flow=post',
    cancelUrl: 'https://payments.example.do/azul/return?flow=post',
    azulOrderId: '987654321',
  };
  const postHash = await createAzulPostVoidRequestHash({ ...base, trxType: 'POST' }, 'test-auth-key');
  const voidHash = await createAzulPostVoidRequestHash({ ...base, trxType: 'VOID' }, 'test-auth-key');
  if (postHash.length !== 128 || voidHash.length !== 128) throw new Error('POST/VOID AuthHash must be 512-bit hexadecimal');
  if (verifyHexHash(postHash, voidHash)) throw new Error('POST and VOID must have distinct AuthHash values');
});

Deno.test('creates and verifies response AuthHash', async () => {
  const fields = {
    orderNumber: 'KL1234567890ABCDEF',
    amount: '10000',
    authorizationCode: 'AUTH123',
    dateTime: '20261204120000',
    responseCode: '00',
    isoCode: '00',
    responseMessage: 'APROBADA',
    errorDescription: '',
    rrn: '123456789012',
  };
  const hash = await createAzulResponseHash(fields, 'test-auth-key');
  if (!verifyHexHash(hash, hash)) throw new Error('Valid response AuthHash was rejected');
  if (verifyHexHash(hash, '0'.repeat(128))) throw new Error('Invalid response AuthHash was accepted');
});

Deno.test('escapes HTML form values', () => {
  const escaped = escapeHtml(`<script a="b">&'c'</script>`);
  if (escaped !== '&lt;script a=&quot;b&quot;&gt;&amp;&#39;c&#39;&lt;/script&gt;') {
    throw new Error('HTML values were not escaped');
  }
});

Deno.test('selects only the documented AZUL payment page hosts', () => {
  if (getAzulPaymentPageUrl('test') !== 'https://pruebas.azul.com.do/PaymentPage/') throw new Error('Wrong test endpoint');
  if (getAzulPaymentPageUrl('production') !== 'https://pagos.azul.com.do/PaymentPage/Default.aspx') throw new Error('Wrong production endpoint');
  let rejected = false;
  try { getAzulPaymentPageUrl('other'); } catch { rejected = true; }
  if (!rejected) throw new Error('Unknown environment must fail closed');
});
