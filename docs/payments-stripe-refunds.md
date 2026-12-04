# Devoluciones Stripe desde administración

## Alcance
La sección **Administración → Pagos y devoluciones** permite consultar los cobros Stripe de Klipp y solicitar devoluciones completas o parciales a la tarjeta original. Cada solicitud requiere un motivo y queda registrada en `admin_audit_log`.

## Flujo y controles
1. El panel consulta pagos Stripe con PaymentIntent y calcula el saldo disponible descontando devoluciones confirmadas y solicitudes pendientes.
2. El administrador con permiso `finance.reconcile` envía el pago, importe en unidades menores (DOP × 100) y motivo.
3. La Edge Function valida el JWT de Supabase y el permiso financiero en servidor. No confía en el importe disponible que muestre la app.
4. Una RPC bloquea el pago y el payout profesional, comprueba el importe restante y reserva la devolución. Solo se permite si el payout asociado sigue pendiente; si ya fue pagado, el caso exige revisión financiera manual.
5. La Edge Function solicita la devolución a Stripe usando el PaymentIntent, una clave de idempotencia derivada de la solicitud y metadatos de Klipp.
6. El webhook firmado procesa `refund.created`, `refund.updated` y `refund.failed`. El estado final se aplica de forma idempotente.
7. Si la devolución se confirma, el saldo pendiente del profesional se ajusta proporcionalmente al importe neto cobrado. Un trigger impide marcar el payout como pagado mientras haya una devolución en curso.
8. Cuando la suma de devoluciones confirmadas alcanza el importe del pago, el pago pasa a `refunded`. Una devolución parcial mantiene el estado de cobro original.

## Límites deliberados
- No se permite devolver pagos de otros proveedores.
- No se permiten devoluciones sobre pagos sin PaymentIntent.
- No se permiten devoluciones cuando el payout profesional ya fue pagado o no existe.
- El sistema no intenta recuperar transferencias ya enviadas a profesionales; esos casos requieren un procedimiento de conciliación y recuperación separado.
- La devolución solicitada a Stripe no equivale a que el banco del cliente ya haya abonado el dinero. Los plazos dependen del emisor de la tarjeta y del método de pago.
- El flujo no cambia automáticamente el estado operativo de la reserva. El agente debe resolver la incidencia y gestionar la reserva por separado.

## Secretos y despliegue
Reutiliza `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` y las variables Supabase ya usadas por las funciones de Checkout. No se añade ningún secreto al repositorio.

La migración `20261204190000_stripe_admin_refunds.sql` es código fuente pendiente de reconciliación de historiales. No se ha aplicado a QA ni producción y la Edge Function no se ha desplegado.

## Pruebas necesarias antes de activar
- Administrador con `finance.reconcile`, administrador solo lectura, usuario cliente y usuario profesional.
- Devolución completa, parcial, repetición de solicitud, importe superior al saldo, dos solicitudes simultáneas, Stripe 4xx/5xx, webhook duplicado y eventos fuera de orden.
- Verificar que un payout pendiente se ajusta, que un payout pagado bloquea el inicio de devolución y que un payout no puede pasar a pagado mientras la devolución está pendiente.
- Confirmar en modo test de Stripe el comportamiento de DOP y el reflejo de la devolución en el Dashboard.
