# Auditoría funcional del 29/11/2026

Revisión módulo por módulo (caja, sin conexión, stock, clientes y fiado, administración, reportes,
códigos, base de datos). Cada hallazgo se reprodujo antes de arreglarlo. Verificación final:
`npm run verify` (602 tests), pgTAP (778 tests), e2e (3 de 3) y la prueba exploratoria en local
(T1 a T8) sobre una base recién reseteada.

## Arreglado

| Módulo | Qué pasaba | Ahora |
| --- | --- | --- |
| Sesión sin conexión | Con el token vencido y sin internet, la app sacaba a la empleada a la pantalla de ingreso en medio del turno. | Sigue con el último perfil y vuelve a verificar al volver la conexión. |
| Sincronización | Sin sesión, la cola se enviaba igual y las ventas quedaban marcadas como rechazadas. | Sin sesión no envía nada. |
| Rechazos | Una operación rechazada quedaba oculta. | El indicador muestra «Reintentar». Los ajustes, fraccionamientos y repos rechazados avisan el motivo. |
| Caja | La actualización de la app podía recargar la página con una venta a medio cargar. | Espera a que el carrito quede vacío. |
| Caja | «Cobrar» quedaba girando con la red colgada (control de stock de granel). | Corta a los 4 s y sigue. |
| Catálogo | Recién al recargar se veían precios nuevos. | Se actualiza solo cada 10 minutos. |
| Precios masivos | El redondeo con piso subía precios bajos. Un rubro no incluía sus subrubros. Productos a $0 recibían precio. Más de 1000 cambios se cortaban. | Redondea sin piso, incluye subrubros, saltea precio 0 y pagina. |
| Balanza | Al convertir a precio por gramo, los precios por sucursal quedaban por bolsa. | Se convierten también. |
| Productos | Cambiar la unidad base de un producto con lotes o ventas rompía cantidades. | La base lo impide. |
| Rubros | Fusionar un rubro dentro de un hijo suyo armaba un ciclo. | Se impide. |
| Fraccionamiento | Cerrar la bolsa con merma calculada en el equipo podía no cuadrar. | La merma la calcula la base. |
| Vencimiento | La fecha de vencimiento tras abrir usaba UTC (un día antes de noche). | Usa la hora de Argentina. |
| Venta de granel | Se descontaba de una bolsa cerrada habiendo una abierta. | Primero la abierta. |
| Stock | Lotes agotados contaban como activos; «Abrir bolsa» aparecía en frascos; el historial de traspasos no se actualizaba; «Seleccionar todo» tocaba lo no visible. | Corregido. |
| Listas | Códigos, carga por mostrador, balanza y precios se cortaban en 1000 filas. | Paginan. |
| Importes | «1.500» se tomaba como 1,5 en pagos de fiado y límites. | Acepta punto de miles. |
| Anular venta | Si la base no la anulaba (permisos), igual decía que sí. No avisaba de la factura emitida. | Controla la fila y avisa que hace falta una nota de crédito. Reportes se recarga. |
| Fiado sin conexión | Pagos ya sincronizados se sumaban dos veces; los rechazados restaban. | Cuenta cada operación una vez. |
| Sucursales | Desactivar una sucursal dejaba turnos abiertos; las listas no se enteraban. | Cierra los turnos y avisa a toda la app. |
| Auditoría | Campos fiscales y efectivo contado sin nombre legible. | Con nombre y formato de moneda. |

## Para decidir

1. Los pagos de fiado en efectivo no entran en el efectivo esperado del cierre. Hace falta guardar
   el medio de pago y el turno en cada pago.
2. Ventas sin conexión que la base rechaza para siempre: precio por debajo del 50 % del catálogo,
   granel sin stock, cuenta desactivada. Propuesta: aceptarlas y dejar un aviso para revisar.
3. La cola sin conexión se comparte entre usuarios del mismo equipo.
4. Archivar un producto no pide confirmación y no hay forma de reactivarlo desde la pantalla.
5. El historial de precios muestra la unidad vieja después de convertir a Balanza.
6. La copia local de lotes y de sucursales se comparte entre usuarios del mismo equipo.
7. «Se terminó» con stock restante lo deja en un lote cerrado.
8. Un turno abierto sin conexión que la base rechaza no tiene forma de resolverse.

## Qué no se probó

- La emisión real de ARCA (CAE).
- Lector y balanza físicos.
