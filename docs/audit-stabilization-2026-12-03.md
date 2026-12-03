# Auditoría de estabilización — 3 de diciembre de 2026

## Alcance y límites
Revisión estática del repositorio `main`, lectura de configuración/migraciones, consulta de los proyectos Supabase conectados y métricas agregadas de producción. No se modificó producción ni se ejecutaron migraciones. No equivale a pentest ni a aceptación E2E en dispositivos físicos.

## Hallazgos confirmados

### P0 — Sincronización de entornos
- El repositorio `main` documenta AZUL como pasarela inicial y contiene migraciones de integridad de intentos AZUL.
- El proyecto QA contiene funciones/migraciones adicionales (incluyendo Stripe y soporte) que no están representadas en el árbol de código de `main` revisado.
- No promover migraciones QA a producción hasta identificar la fuente de verdad, comparar esquemas y revisar dependencias y secretos.

### P0 — Seguridad
- Supabase no reportó hallazgos críticos en la consulta realizada; sí hay advertencias de seguridad/performance que requieren triage.
- Producción: se observaron 53 funciones SECURITY DEFINER ejecutables por authenticated, 23 políticas RLS con oportunidades de optimización y 7 políticas permisivas duplicadas. Estos conteos no prueban por sí mismos una vulnerabilidad: revisar cuerpo, search_path, grants y autorización de cada función.
- Protección contra contraseñas filtradas desactivada.
- Revisar acceso a Storage de documentos de verificación, límites de tasa, secretos y callbacks de pago.

### P1 — Configuración financiera
- Producción tiene `commission_pct = 7` y `request_expiry_minutes = 120`.
- El estado inicial del campo en Administración usaba 20%, aunque carga después la configuración del backend. Se corrige el fallback visual a 7% en esta rama.

### P1 — Capacidad operativa
- Consulta agregada de producción: 9 servicios activos, 40 tarifas de catálogo, 1 profesional aprobado, 1 servicio profesional activo, 0 reservas y 0 pagos.
- El profesional aprobado no tiene aceptación de política de equipamiento ni cobertura geográfica configurada. No se considera operativo para el despacho automático.

### P1 — Calidad CI
- El workflow ejecuta lint global con `continue-on-error: true` y lint dirigido sobre un conjunto de pantallas. TypeScript y export web sí bloquean el job.
- Mantener la visibilidad de deuda técnica, pero introducir baseline explícito y hacer que los errores nuevos bloqueen CI. Añadir tests de negocio y seguridad.

### P1 — Marca y UX
- Existe PR #40 como draft para la actualización visual premium y uso del activo oficial de marca. Su propia descripción deja pendientes los flujos autenticados completos y la aceptación en dispositivos iOS/Android.
- No fusionar hasta ejecutar pruebas autenticadas Cliente, PRO y Admin y revisar los conflictos/diferencias con cambios posteriores en main.

## Plan de remediación seguro
1. Congelar promoción de migraciones hasta generar diff de esquema producción/QA y mapa migración↔código.
2. Inventariar las 53 funciones SECURITY DEFINER: propietario, search_path, grants, validación auth.uid(), autorización por rol/permiso, acceso a tablas/Storage y pruebas negativas.
3. Revisar RLS por tabla y rol, duplicados, políticas demasiado amplias e índices sugeridos; validar con pruebas de acceso cruzado.
4. Activar protección contra contraseñas filtradas y revisar configuración de autenticación.
5. Definir pasarela única del MVP. Mantener AZUL como decisión de la documentación actual hasta aprobación explícita de un cambio; no asumir que Stripe en QA está listo para producción.
6. Ejecutar E2E con cuentas separadas cliente, profesional y administrador; probar asignación concurrente, expiración, cancelación, GPS, notificaciones, pagos y callbacks idempotentes.
7. Fusionar PR #40 sólo tras pruebas visuales/responsive y flujos autenticados en web y dispositivos físicos.
8. Endurecer CI: lint incremental sin tolerar regresiones, tests de RPC/Edge Functions, chequeo de migraciones y build.

## Cambio aplicado en esta rama
- Administración: el valor inicial del campo de comisión se alinea a 7%, coincidente con la configuración de producción y la migración de tarifa vigente. El backend sigue siendo la fuente de verdad.

## Criterios de salida
- Diff de esquemas producción/QA revisado y aprobado.
- Cero hallazgos críticos abiertos; advertencias restantes justificadas.
- Pruebas de autorización negativas superadas.
- Flujo Cliente→oferta→aceptación→pago validado sin confirmación falsa.
- CI verde con controles bloqueantes.
- Aceptación de interfaz en web, iOS y Android.


## Resultados de verificación ampliada — 3 de diciembre de 2026

### CI de PR #41
- Workflow run 47068276653 terminó con conclusión `success`.
- `Edge Function checks`: correcto (tests de utilidades compartidas y type-check de los dispatchers y ETA).
- `Lint and TypeScript`: correcto; pasaron los lint dirigidos de pantallas/componentes modificados, TypeScript y export web.
- Esto valida el commit probado en CI, no sustituye pruebas de sesión real, pagos, GPS ni dispositivos físicos.

### Diferencia de migraciones entre producción y QA
- Producción registra 54 migraciones; QA registra 121.
- Sólo 30 nombres de migración coinciden literalmente entre ambos historiales. Los identificadores/versiones tampoco coinciden en la mayoría de los casos, por lo que comparar únicamente números de versión sería engañoso.
- QA incorpora una línea de trabajo de pagos prepago AZUL, conciliación de callbacks, Stripe/Connect, soporte/IA, privacidad de reservas y ajustes operativos que no aparecen como migraciones equivalentes en el historial de producción consultado.
- La divergencia no se resuelve copiando las 67 entradas de QA: primero hay que comparar el esquema efectivo (tablas, columnas, constraints, índices, policies, triggers, funciones, grants, buckets y Edge Functions) y decidir qué características forman parte del producto aprobado.
- Resultado: promoción QA→producción bloqueada hasta generar y revisar un diff semántico y un plan de migración reproducible.

### Revisión de SECURITY DEFINER en producción
- El asesor de Supabase muestra 53 funciones SECURITY DEFINER ejecutables por `authenticated`; la consulta de QA mostró 69. El aviso es de exposición del RPC, no una prueba automática de bypass.
- Las funciones de producción consultadas tienen `search_path` fijado. Se comprobó que las funciones internas/trigger no son ejecutables por `authenticated` o `anon` cuando corresponde.
- En el subconjunto ejecutable por `authenticated`, dos funciones no contienen una comprobación explícita de identidad/rol en el cuerpo: `get_available_pros_at_location` e `is_approved_active_professional`. Ambas son consultas de descubrimiento/estado, no operaciones de escritura; `anon` no tiene EXECUTE. Deben conservarse sólo si su exposición de datos públicos está aprobada, con límites de tasa y revisión de campos devueltos.
- Las RPC administrativas revisadas sí muestran controles como `auth.uid()`, `has_admin_permission(...)` o `is_super_admin()`. Esto reduce el riesgo, pero no sustituye pruebas negativas con cuentas Cliente, PRO, empleado y propietario.
- No se revocaron permisos ni se alteraron funciones en producción: hacerlo en bloque podría romper el flujo de Administración y de operaciones.

### Advertencias de seguridad y rendimiento pendientes
- Protección de contraseñas filtradas desactivada en producción.
- Funciones SECURITY DEFINER expuestas a authenticated: revisar allowlist de RPC y reducir grants sólo después de mapear llamadas reales desde la app.
- Avisos RLS/performance: políticas permisivas múltiples y expresiones RLS que pueden optimizarse; cada política debe fusionarse sólo tras probar acceso propio, ajeno, rol Cliente, PRO y Admin.
- `pg_net` aparece instalado en `public`; revisar traslado a un esquema no expuesto sin interrumpir jobs/webhooks.

### Decisiones y bloqueos
- AZUL sigue siendo la pasarela documentada para el MVP. Stripe existe en QA, pero no se promueve ni se considera habilitado para producción.
- No se activaron pagos ni se generaron cobros; la documentación AZUL confirma que faltan afiliación, credenciales, homologación y pruebas de callbacks.
- No se fusionó PR #40 (rediseño) ni PR #41 (estabilización). PR #41 sigue Draft deliberadamente hasta completar diff de esquema, pruebas negativas de autorización y aceptación E2E en dispositivos.
- No se cambió Auth, RLS, grants, extensiones ni migraciones en producción.


### Comparación semántica del esquema efectivo (consulta read-only)
Se comparó el inventario real de objetos de `public` en ambos proyectos, no sólo el historial de migraciones:

| Objeto | Producción | QA |
|---|---:|---:|
| Tablas | 40 | 51 |
| Vistas | 1 | 1 |
| Columnas | 304 | 447 |
| Políticas RLS | 52 | 60 |
| Funciones públicas | 89 | 132 |
| Triggers | 27 | 37 |

- QA tiene 12 tablas que no aparecen en producción: `booking_creation_idempotency`, tablas de Stripe Connect/webhooks/disputas/ledger/refunds/transfers y tablas de soporte. Producción conserva `booking_offers`, que no aparece en QA.
- QA incorpora campos de idempotencia de reserva, expiración/checkout, conciliación y reembolsos en `bookings` y `payments`, además de campos Stripe. Esos campos no están presentes en producción según el inventario consultado.
- La inspección de funciones confirma que las funciones Stripe y de soporte asociadas a esa línea de cambios están en QA, no en producción. Por tanto, Stripe no está desplegado como integración funcional en producción aunque sí exista código/migraciones en QA.
- La diferencia de políticas RLS (52 vs 60), funciones (89 vs 132) y triggers (27 vs 37) impide tratar QA como simple réplica de producción. Hay que decidir cuáles de esas funciones se desean llevar al producto, revisar su autorización y escribir migraciones nuevas y secuenciales sobre el esquema real de producción.
- El diff de inventario no compara todavía todos los índices, constraints, grants, buckets de Storage, secretos ni cron jobs; por tanto, no es un diff de despliegue completo.

**Conclusión técnica:** no existe una ruta segura de promoción automática de QA a producción. Antes de activar pagos o soporte nuevo, hace falta un plan de convergencia con migraciones pequeñas, pruebas de regresión y restauración probada.


### Estado de la PR visual #40
- PR #40 sigue abierta y en Draft, con 31 archivos modificados (805 adiciones y 426 eliminaciones en la consulta realizada).
- Su workflow 46282634909 terminó correctamente: lint dirigido, TypeScript, Expo Web export y Edge Function checks.
- La validación automatizada confirma compilación y controles CI definidos, pero no demuestra que los flujos autenticados Cliente/PRO/Admin sean correctos ni que el render nativo iOS/Android esté aceptado.
- Se mantiene sin fusionar hasta completar esas pruebas con cuentas de prueba y dispositivos reales.


## Decisión de producto — Stripe como pasarela principal

El criterio del propietario del producto cambia la decisión anterior: **Stripe pasa a ser la pasarela objetivo del MVP de Klipp** por su capacidad de aceptar pagos internacionales. AZUL deja de ser la opción principal prevista; no se debe seguir desarrollando el flujo AZUL como camino de pago por defecto salvo que se necesite un fallback local aprobado.

### Arquitectura objetivo
- Cobros de clientes: Stripe Payments (PaymentIntents o Checkout, según el flujo UX final), importes calculados y verificados en backend, moneda/importe fijados en la reserva y confirmación únicamente mediante webhook firmado.
- Idempotencia obligatoria en creación de reservas/intentos, procesamiento de webhooks y reintentos; gestionar eventos duplicados, tardíos y fuera de orden.
- Nunca confiar en importe, comisión, moneda ni estado enviado por el cliente; no almacenar PAN/CVC; secretos Stripe sólo en Edge Function Secrets.
- Comisión Klipp actual: 7%, calculada en backend. La política fiscal, moneda de cobro/liquidación, reembolsos, disputas y payout deben definirse antes de producción.
- Stripe Connect sólo se usará para payouts/onboarding si Stripe confirma que el país de la plataforma, el país de cada profesional y el flujo de fondos son compatibles. No asumir que tener Stripe Payments habilitado permite crear connected accounts en República Dominicana.

### Restricción de país y estructura legal (bloqueo de diseño)
- La lista oficial de disponibilidad de Stripe incluye España y no incluye República Dominicana. Una empresa registrada en un país admitido puede vender a clientes internacionales; para abrir una cuenta de Stripe en un país distinto al principal se exige, en general, entidad legal, identificación fiscal, ubicación física, teléfono y cuenta bancaria física en ese país.
- Por tanto, si Klipp opera jurídicamente desde una entidad española elegible, puede estudiar Stripe Payments para cobrar a clientes de República Dominicana y otros países, sujeto a revisión de Stripe, riesgo y métodos de pago disponibles.
- Si la entidad que cobra está constituida únicamente en República Dominicana, no se puede asumir que podrá abrir una cuenta Stripe Payments estándar.
- Los pagos a profesionales dominicanos son un flujo distinto al cobro del cliente. Connect cross-border exige que la plataforma y las cuentas conectadas estén en países admitidos; Global Payouts puede servir para pagos a destinatarios sin cuenta Stripe, pero depende de disponibilidad, aprobación y obligaciones regulatorias de la plataforma.

### Estado de implementación
- QA contiene una línea de Stripe Payments/Connect, webhooks, reembolsos y transferencias, pero producción no tiene desplegados los objetos y funciones correspondientes según el diff de esquema realizado.
- No copiar esas migraciones directamente. Primero auditar la implementación de QA contra el código de la app, revisar los webhooks y secretos, y después portar el conjunto necesario como migraciones nuevas y secuenciales sobre producción.
- AZUL queda en pausa como pasarela principal. No activar Stripe ni procesar transacciones hasta confirmar país de la entidad de Klipp, elegibilidad de Stripe Connect/payouts para los profesionales en República Dominicana, cuenta Stripe verificada y pruebas de sandbox y webhooks.

Referencias oficiales consultadas: https://stripe.com/global ; https://support.stripe.com/questions/requirements-to-open-a-stripe-account-in-another-country ; https://support.stripe.com/questions/pay-out-to-connected-accounts-in-other-countries
