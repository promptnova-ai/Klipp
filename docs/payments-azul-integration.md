# Integración de pagos de Klipp con AZUL

## Decisión técnica

Usar inicialmente la **Página de Pago AZUL** para web y app móvil. El cliente introduce los datos de tarjeta en la página alojada por AZUL; Klipp no debe capturar ni almacenar PAN, fecha de expiración ni CVV.

Documentación oficial consultada:
- https://dev.azul.com.do/Pages/developer/pages/documents/index.aspx
- https://dev.azul.com.do/Pages/developer/documentos/plugins/Documento-E-Commerce-AZUL-Pagina-Pagos-(Espanol)-2023-08.pdf

AZUL exige afiliación, credenciales de pruebas, pruebas de certificación y credenciales de producción. La URL de pruebas y las credenciales son distintas de producción.

## Flujo previsto

1. El profesional acepta y la reserva queda en `awaiting_payment`.
2. El cliente pulsa «Pagar» desde su reserva.
3. Una Edge Function autenticada verifica que el usuario es el cliente propietario, que la reserva sigue en `awaiting_payment`, que tiene profesional asignado y que no existe ya un pago activo.
4. El backend crea un intento de pago con importe obtenido exclusivamente de `bookings.price_dop`; nunca acepta importe, comisión o destinatario del cliente.
5. El backend genera el formulario POST de AZUL y su `AuthHash` HMAC-SHA512 usando `AuthKey` guardada como secreto. El navegador envía el formulario a la página de pago AZUL.
6. AZUL devuelve al cliente a las URLs de aprobado, declinado o cancelado. La página de retorno no cambia por sí sola el estado de la reserva.
7. Una Edge Function verifica el `AuthHash` de respuesta, el número de orden, el importe exacto, la moneda y el código de respuesta. Debe bloquear repetición de callbacks y resultados incompatibles.
8. Sólo después de verificar una respuesta aprobada se registra el pago como `held` y se cambia la reserva a `scheduled` dentro de una operación atómica. Se crea o actualiza el payout del profesional con el importe calculado por el backend.
9. Si se declina, se registra `failed`; la reserva no se confirma. Si se cancela, se mantiene pendiente para que el cliente pueda reintentar mientras la reserva siga siendo válida.
10. Las conciliaciones y reembolsos deben ejecutarse desde backend y dejar trazabilidad.

## Reglas financieras

- Moneda: DOP, confirmando con AZUL el valor exacto que exige su campo `CurrencyCode`.
- Comisión Klipp: 7 %, calculada en la reserva por backend.
- Importe de cobro: el precio total aceptado por el cliente, sin confiar en datos del dispositivo.
- El importe de ITBIS debe definirse con asesoría fiscal y la configuración de AZUL; no asumir automáticamente que es cero.
- No almacenar datos de tarjeta ni incluirlos en logs.
- La aprobación del navegador no equivale a una señal fiable hasta validar la firma HMAC y todos los campos de la transacción.
- Los pagos capturados por AZUL se liquidan al comercio afiliado. Los pagos a profesionales requieren un proceso separado de payout y conciliación; no asumir que AZUL hace split automático.

## Datos que Klipp necesita recibir de AZUL

Guardar exclusivamente en Supabase Edge Function Secrets:
- `AZUL_MERCHANT_ID`
- `AZUL_MERCHANT_NAME`
- `AZUL_MERCHANT_TYPE`
- `AZUL_CURRENCY_CODE`
- `AZUL_AUTH_KEY`
- `AZUL_ENV` (`test` o `production`)
- `AZUL_ITBIS_POLICY` / configuración fiscal aprobada

Además:
- URLs HTTPS autorizadas para aprobado, declinado y cancelado. Deben compartir el dominio registrado por AZUL para el comercio; si se usa Supabase Edge Functions, será necesario un dominio personalizado o un proxy en el dominio aprobado.
- `AZUL_ITBIS_RATE_BPS`: tasa en puntos básicos aprobada por el área fiscal. Si el comercio está exento, configurar 0 solo con confirmación contable.
- `AZUL_PRICE_INCLUDES_ITBIS=true`: el precio de la reserva debe incluir ITBIS; el campo ITBIS se calcula como parte del total.
- `KLIPP_PAYMENT_RETURN_URL`: ruta web HTTPS o deep link `klipp://` para volver a la aplicación tras la respuesta.
- Credenciales de pruebas y documentación vigente entregada al comercio.
- Confirmación de si el producto contratado permite venta inmediata o preautorización HOLD/POST y cuáles son sus plazos y condiciones.
- Confirmación de liquidación, comisiones, devoluciones, contracargos y calendario de abono.

## Código de integración preparado

Se han añadido estas Edge Functions, todavía sin desplegar ni activar:

- `azul-create-checkout`: exige sesión del cliente, comprueba que la reserva le pertenece y crea el intento con el importe leído del backend.
- `azul-checkout`: consume un token de un solo uso y genera el formulario POST de AZUL. No requiere JWT porque el token aleatorio se valida contra su hash almacenado.
- `azul-return`: verifica el AuthHash HMAC-SHA512 antes de llamar a `finalize_azul_payment_attempt`. Una cancelación sin firma solo vuelve a la app; nunca marca el pago como aprobado ni declinado.

La firma se calcula con HMAC-SHA512 y el mensaje Unicode UTF-16LE, según el manual de AZUL. No se almacenan PAN, CVV ni fecha de expiración. El checkout se bloquea si faltan secretos, URLs aprobadas, moneda o política fiscal.

Secretos requeridos en cada proyecto Supabase:

- `AZUL_ENV` (`test` o `production`)
- `AZUL_MERCHANT_ID`, `AZUL_MERCHANT_NAME`, `AZUL_MERCHANT_TYPE`
- `AZUL_CURRENCY_CODE` (valor exacto entregado por AZUL; no se asume que sea `DOP`)
- `AZUL_AUTH_KEY`
- `AZUL_ITBIS_RATE_BPS` y `AZUL_PRICE_INCLUDES_ITBIS=true`
- `AZUL_APPROVED_URL`, `AZUL_DECLINED_URL`, `AZUL_CANCEL_URL`
- `KLIPP_PAYMENT_RETURN_URL` (opcional; si falta, se ofrece el deep link `klipp://`)

La integración sigue deshabilitada hasta que AZUL facilite afiliación, moneda exacta, claves de prueba, tasa/política fiscal y autorice los dominios de retorno.

## Condiciones para activar pagos

No habilitar el botón de pago ni confirmar reservas hasta:
- tener afiliación y credenciales de AZUL;
- completar las pruebas en su entorno de certificación;
- validar firmas y callbacks de éxito, declinación y cancelación;
- probar doble callback, callback fuera de orden, importe manipulado, pago repetido y timeout;
- disponer de política pública de cancelación y reembolso, privacidad, términos y datos de contacto.

## Estado actual

La aplicación muestra el estado de pago asociado a la reserva. El código de backend AZUL está preparado en la rama de reparación y tiene pruebas unitarias de formato, cálculo de ITBIS y AuthHash; todavía no se ha desplegado, no se han configurado secretos y no se ha simulado un cobro real. La homologación y activación quedan pendientes de los datos del comercio y de la certificación de AZUL.
