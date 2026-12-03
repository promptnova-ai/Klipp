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
