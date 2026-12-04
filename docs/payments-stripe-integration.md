# Stripe Checkout para Klipp

## Decisión y alcance

Klipp se constituye/opera desde España y utiliza Stripe como pasarela de cobro inicial. El catálogo y las reservas mantienen precios en DOP. No se integra AZUL en el flujo inicial.

Esta primera fase implementa Stripe Checkout para cobrar al cliente y registrar el pago confirmado por webhook. No implementa ni simula una cuenta bancaria de los profesionales, Stripe Connect ni liquidaciones a República Dominicana.

## Hallazgo crítico de liquidaciones internacionales

La documentación de Stripe indica que Connect cross-border payouts self-serve está limitado a plataformas y cuentas conectadas en US, UK, EEA, Canadá y Suiza. No permite asumir que una cuenta conectada domiciliada en República Dominicana pueda recibir transferencias cross-border por Connect.

Global Payouts sí lista a República Dominicana como destino de pagos en DOP, pero España figura como país de plataforma en private preview (solicitud de acceso). Además, Stripe indica que Global Payouts requiere Treasury y que es una solución para negocios que ya cuentan con las licencias necesarias para mover dinero. Por tanto, antes de activar liquidaciones hay que obtener confirmación de Stripe, acceso habilitado para la entidad española de Klipp y validación legal del modelo de pagos. Hasta entonces los payouts permanecen como pasivo interno pendiente, sin transferencias automáticas.

Fuentes oficiales:
- https://docs.stripe.com/connect/connect-cross-border-payouts
- https://docs.stripe.com/global-payouts
- https://docs.stripe.com/global-payouts/recipient-countries
- https://docs.stripe.com/changelog/clover/2026-02-25/cross-border-payouts-new-countries

## Flujo de cobro

1. El profesional acepta una reserva y esta pasa a `awaiting_payment`.
2. El cliente autenticado solicita Checkout indicando únicamente el UUID de la reserva.
3. La Edge Function consulta al usuario en Supabase Auth y crea un intento mediante RPC con service role. El precio se obtiene de `bookings.price_dop`; no se acepta precio, moneda ni comisión enviados por el dispositivo.
4. Stripe Checkout recibe una línea de producto con moneda DOP y el importe menor calculado en servidor. La disponibilidad real de DOP para la cuenta española debe probarse con Stripe en modo test y confirmarse en el Dashboard antes de activar producción.
5. Stripe redirige al usuario, pero la redirección no confirma el pago.
6. `stripe-webhook` verifica la firma HMAC del cuerpo original y tolerancia temporal. Solo los eventos firmados y los importes/monedas coincidentes pueden cambiar el estado.
7. Una RPC transaccional e idempotente marca el pago como `held`, la reserva como `scheduled` y crea el registro contable del payout profesional.
8. Los eventos duplicados no duplican pagos ni payouts. Un fallo/expiración deja el intento como `failed` y permite un nuevo intento.

El estado interno `held` significa fondos cobrados y aún no liquidados al profesional en el ledger de Klipp; no constituye una afirmación de escrow legal ni implica que Stripe mantenga los fondos en una cuenta segregada.

## Edge Functions

- `stripe-create-checkout-session`: requiere JWT de Supabase; recibe `bookingId` y crea una sesión Checkout idempotente.\n- La pantalla «Mis reservas» muestra el botón «Pagar de forma segura» solo mientras la reserva está en `awaiting_payment`.
- `stripe-webhook`: endpoint público de Stripe; valida `Stripe-Signature` y procesa los eventos admitidos.

Eventos usados:
- `checkout.session.completed`
- `checkout.session.async_payment_succeeded`
- `checkout.session.expired`
- `checkout.session.async_payment_failed`

## Secretos

Configurar en Supabase Edge Function Secrets (nunca en la app ni en Git):
- `STRIPE_SECRET_KEY`
- `STRIPE_WEBHOOK_SECRET`
- `APP_ORIGIN` (dominio HTTPS autorizado de Klipp)

El runtime Supabase proporciona `SUPABASE_URL`, `SUPABASE_ANON_KEY` y `SUPABASE_SERVICE_ROLE_KEY`.

## Condiciones antes de producción

- Confirmar en la cuenta Stripe española que DOP está habilitado como moneda de presentment para pagos con tarjeta; validar importes mínimos, redondeo y liquidación EUR.
- Completar pruebas Checkout en test mode: pago aprobado, cancelación, expiración, webhook duplicado, webhook con firma inválida, importe/moneda alterados, reserva cancelada durante Checkout y timeout de Stripe.
- Configurar el endpoint webhook en Stripe Dashboard y copiar su signing secret a Supabase.
- Definir con asesoría fiscal quién es el merchant of record, el tratamiento de ITBIS/IVA, facturación, cancelaciones, contracargos y la relación contractual con los profesionales.
- Solicitar a Stripe acceso a Global Payouts desde España y confirmar los requisitos de onboarding, payout en DOP y la estructura legal/operativa para los profesionales dominicanos.
- No activar pagos en producción ni transferencias a profesionales hasta completar estas validaciones.

## Estado de este cambio

Código y migración versionados en una rama de trabajo. No se han configurado secretos, desplegado funciones, aplicado migraciones a QA/producción ni realizado cargos reales.
