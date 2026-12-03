# Centro de ayuda, IA y operaciones de soporte

## Experiencia de cliente y profesional

El Centro de ayuda es independiente del chat vinculado a una reserva. El usuario puede asociar una reserva, consultar artículos publicados, hablar con el asistente y pedir que el equipo continúe la conversación. Los accesos directos abren las pantallas reales de la app:

- Cliente: Reservas, Direcciones y Mi cuenta.
- Profesional: Solicitudes, Agenda y Mi perfil.

El asistente recibe únicamente la consulta actual, los últimos mensajes no internos de esa misma conversación, el contexto mínimo de la reserva vinculada y los artículos publicados que coinciden. Los mensajes se limitan y redactan antes de enviarse al proveedor de IA. Las notas internas no se entregan al asistente ni al usuario.

## Qué automatiza la primera línea

La IA puede explicar procedimientos documentados y guiar al usuario por la app. Ejemplos: dónde ver reservas, cómo solicitar un servicio, cómo revisar notificaciones, dónde actualizar el perfil profesional o qué hacer ante un error habitual.

El contenido válido para las respuestas se mantiene en **Admin → Soporte IA → Base de conocimiento**. Edita el artículo, comprueba el contenido y las instrucciones, y publícalo. Un borrador no debe ser visible para el asistente. Mantén las políticas de pagos, cancelaciones, privacidad y seguridad alineadas con los términos vigentes de Klipp.

La IA no debe:
- aprobar devoluciones, compensaciones o cancelaciones;
- modificar pagos, reservas, tarifas, disponibilidad ni cuentas;
- confirmar una operación sin respuesta verificada del sistema o del proveedor;
- solicitar contraseñas, OTP, CVV, números completos de tarjeta o documentos;
- revelar datos de otras personas o notas internas.

Los casos de seguridad, fraude, cargos no reconocidos, pagos duplicados, contracargos, solicitudes de devolución/anulación, reclamaciones y peticiones expresas de un agente se derivan al equipo. Cuando no existe artículo publicado o una respuesta fiable, el caso también debe escalarse.

Tras una respuesta del asistente, el usuario puede confirmar que quedó resuelta. Esa confirmación cierra solo la conversación de soporte; nunca altera una reserva ni un pago.

## Gestión diaria desde Administración

1. Abre **Soporte IA** y filtra por Todas, Por atender, Abiertas o Resueltas.
2. La bandeja ordena primero la prioridad más alta y después los casos que requieren atención.
3. Abre un ticket, revisa quién lo creó, su rol, la reserva asociada y el historial.
4. Usa **Asignarme** para responsabilizarte del caso. Cambia la prioridad a Baja, Normal, Alta o Urgente según impacto y riesgo.
5. Para responder, utiliza una plantilla rápida como punto de partida y personaliza el mensaje. Las plantillas solo rellenan el borrador; no se envían automáticamente.
6. Las **Notas internas** son solo para el equipo. No incluyas información de tarjeta, contraseñas ni datos innecesarios.
7. Para cerrar un caso humano, escribe una nota de resolución que describa la comprobación y la respuesta comunicada. Puedes reabrir el caso si vuelve a ser necesario.

## Pagos y devoluciones

### Stripe Connect (entorno QA)

El panel puede preparar devoluciones parciales o completas de pagos Stripe que cumplan las reglas de la base de datos. Se requiere el permiso `payments.refund` o ser superadministrador. La acción exige motivo e importe, guarda una nota de auditoría, usa claves de idempotencia y consulta el estado de Stripe. Si se reembolsa al cliente pero queda pendiente la reversión de la transferencia al profesional, el panel lo muestra como pendiente de conciliación; no lo presenta como totalmente completado.

No pruebes el flujo con dinero real. Una respuesta de procesamiento no equivale a una devolución completada.

### AZUL (proyecto principal)

El proyecto principal utiliza el esquema de pagos AZUL y no comparte el libro mayor Stripe Connect de QA. El panel no debe ofrecer la devolución Stripe para un pago AZUL ni permitir marcarlo manualmente como devuelto.

Para AZUL será necesario completar primero la integración de cobro, registrar y verificar la referencia de la operación original, configurar las credenciales del comercio como secretos de servidor y certificar el flujo en el entorno de pruebas. La anulación antes de liquidación y la devolución de una operación liquidada son operaciones distintas del proveedor; el backend deberá elegir la operación correcta según el estado confirmado y registrar la respuesta de AZUL. No almacenar PAN, CVV ni caducidad de tarjeta.

Documentación del proveedor: https://dev.azul.com.do/Pages/developer/pages/documents/index.aspx

## Límites de entorno y requisitos de publicación

La migración y las Edge Functions de soporte/refund de esta rama se han trabajado contra QA. No desplegar el módulo al proyecto principal hasta:

- aplicar y verificar las migraciones de soporte, permisos y RLS en el proyecto principal;
- desplegar las Edge Functions con verificación JWT activada y sus secretos de servidor configurados;
- validar el proveedor de pago real de ese entorno (AZUL, no asumir Stripe);
- probar roles Cliente, PRO, soporte y pagos con cuentas de prueba;
- probar realtime, push, asignaciones, cierre/reapertura, límites de mensajes, fallos del proveedor e idempotencia;
- validar devoluciones parciales, completas y conciliación con el proveedor en sandbox;
- revisar los logs para asegurar que no guardan datos sensibles.

El asistente usa `OPENAI_API_KEY` y `OPENAI_SUPPORT_MODEL` como secretos de Edge Function. Si no están configurados o el proveedor no responde, solo se puede devolver el contenido exacto de un artículo publicado o escalar el caso. No incluyas secretos en Expo, Git ni en el contenido de los artículos.
