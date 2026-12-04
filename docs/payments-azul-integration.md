# Integración de pagos de Klipp con AZUL

## Decisión técnica

Usar inicialmente la **Página de Pago AZUL** para web y app móvil. El cliente introduce los datos de tarjeta en la página alojada por AZUL; Klipp no debe capturar ni almacenar PAN, fecha de expiración ni CVV.

Documentación oficial consultada:
- https://dev.azul.com.do/Pages/developer/pages/documents/index.aspx
- https://dev.azul.com.do/Pages/developer/documentos/plugins/Documento-E-Commerce-AZUL-Pagina-Pagos-(Espanol)-2023-08.pdf

AZUL exige afiliación, credenciales de pruebas, pruebas de certificación y credenciales de producción. La URL de pruebas y las credenciales son distintas de producción.

## Flujo previsto

1. El cliente crea una reserva mediante `create_prepaid_service_booking_at_location`. La reserva queda en `payment_pending`; todavía no se envía a ningún profesional.
2. El cliente inicia el pago desde Mis reservas. Una Edge Function autenticada verifica la sesión, la propiedad de la reserva, su ventana de pago y la configuración AZUL.
3. El backend crea el intento con importe tomado exclusivamente de `bookings.price_dop`, un número de orden único y una sesión de checkout de un solo uso. Nunca acepta importe, comisión o destinatario del cliente.
4. El backend genera el formulario POST de AZUL y su `AuthHash` HMAC-SHA512. El navegador envía el formulario a la página alojada por AZUL; Klipp no captura datos de tarjeta.
5. AZUL devuelve al cliente a las URLs registradas de aprobado, declinado o cancelado. Una cancelación sin firma no cambia el estado financiero.
6. La Edge Function de retorno verifica el `AuthHash`, el número de orden, el importe y el código `IsoCode`. Los callbacks repetidos o incompatibles no pueden duplicar ni alterar un pago ya confirmado.
7. Solo una aprobación firmada y con importe exacto registra el pago como `held` y cambia la reserva a `requested`. Después se crean las solicitudes a profesionales; la reserva pasa a `scheduled` cuando un profesional acepta.
8. En asignación automática, Klipp vuelve a ofrecer la solicitud a profesionales compatibles durante un máximo de 10 minutos. Si nadie acepta, la reserva expira y el pago queda marcado para devolución/conciliación.
9. Si AZUL declina, el intento queda `failed`; si se cancela, permanece pendiente hasta que el cliente reintente o venza la ventana de pago.
10. Las devoluciones AZUL se concilian con referencia del proveedor y quedan registradas en auditoría. No se marcará un reembolso como completado hasta confirmarlo en AZUL.

## Reglas financieras

- Moneda: DOP, confirmando con AZUL el valor exacto que exige su campo `CurrencyCode`.
- Comisión Klipp: 7 %, calculada en la reserva por backend.
- En asignación automática se selecciona una combinación real de tarifa y duración de un profesional disponible; el despacho solo ofrece la solicitud a profesionales con esa misma tarifa y duración.
- Importe de cobro: el precio bloqueado en la reserva por backend, nunca un importe enviado por el dispositivo.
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

La aplicación crea reservas en estado `payment_pending`, permite iniciar el checkout AZUL desde Mis reservas y muestra el resultado validado del proveedor. El backend de AZUL y el flujo de retorno están preparados en la rama de reparación; el entorno QA incluye reintentos de despacho y expiración con devolución requerida si ningún profesional acepta. Las Edge Functions AZUL todavía no se han desplegado, no se han configurado secretos y no se ha simulado un cobro real. La homologación y activación quedan pendientes de los datos del comercio y de la certificación de AZUL.
