# Prueba en local del 29/11/2026

Prueba con navegador automático (Playwright) sobre Supabase local, con tres cuentas: dos empleadas
y una administradora, dos cajas en la sucursal Central. Cubre lo que no había probado nadie
todavía. El flujo de la empleada (abrir turno, vender, cortar la conexión, vender sin conexión,
reconectar y cerrar contando el efectivo) ya estaba probado.

| Prueba | Resultado | Hallazgo |
| --- | --- | --- |
| Lector de códigos (teclado rápido + Enter), con el foco fuera del buscador | Anda | El tipeo lento de dígitos no se toma como escaneo, y un código desconocido avisa. |
| Lector con el modal de peso abierto | **Fallaba** | Al abrir «Peso de …» el foco quedaba en la cruz de cerrar: el peso tipeado se perdía y el Enter cerraba el modal. Arreglado en `Modal` (vale para todo modal con un campo `autoFocus`). |
| Balanza: venta de granel por peso (250,5 g) | Anda | Se descuentan 250,5 g del lote y el ítem queda con ese peso. |
| Código de fabricante con dos presentaciones | Anda | Pide elegir la presentación. |
| Dos cajas cobrando a la vez (5 rondas simultáneas) | Anda | 10 ventas en la base, stock exacto, sin rechazos. |
| Excel del catálogo | **Mejorado** | Los precios salían con punto («100.00»), y Excel en español los toma como texto. Los códigos largos se verían como 7,79E+12. La columna de código quedaba vacía si el producto sólo tenía código de fabricante. |
| CSV por tabla | **Mejorado** | Una tabla vacía bajaba un archivo vacío y decía «exportado». Ahora avisa que no hay registros, y si hay filas dice cuántas. |
| Copia completa | Anda | 31 tablas, incluidas `fiscal_settings` e `invoices`. |
| Recuperar desde la segunda copia automática | **Fallaba** | El archivo que se escribe en la carpeta elegida (`pendingOperations`) no se aceptaba: «El archivo no contiene operaciones de la cola.». |
| Enviar a la nube lo recuperado | **Fallaba** | Administración recupera, pero la base rechazaba la venta: «El turno pertenece a otro usuario.». Lo arregla la migración `20261129220000`: administración puede enviarla, y la venta queda a nombre de quien la cobró. |
| Facturación: datos fiscales, factura pendiente, reenviar y anular | Anda | Un CUIT inválido se frena. Cada venta deja su Factura C pendiente. Reenviar devuelve la factura a la cola, y al anular la venta la factura queda Cancelada. |
| «Emitir pendientes ahora» sin la función de servidor | **Fallaba** | El error se borraba al recargar la lista y el botón parecía no hacer nada. |
| Vitrina: el 8.º producto por pantalla y el 9.º desde otra pestaña | Anda | La base frena el 9.º y la foto subida se borra. El mensaje ahora nombra la vitrina («Destacados») y recarga la lista. |
| Cierre con faltante, retomando el turno en otro equipo | **Fallaba** | El resumen del cierre sólo contaba las ventas guardadas en ese equipo. Mostraba «Sobran» todo lo contado, aunque al cerrar la base guardaba bien el faltante. Ahora, con conexión, suma las ventas del turno que ya están en la nube y deja afuera las anuladas. |
| Reportes → Turnos | Anda | Muestra «Faltan $150» en el turno cerrado. |

## Qué no se probó

- La emisión real de ARCA (CAE). Falta el certificado y el punto de venta de web services.
- Un lector y una balanza físicos. El lector se simuló como teclado rápido, y la balanza no manda
  el peso a la computadora: se tipea en el modal.
- Un turno abierto sin conexión en un equipo que se pierde antes de enviarlo. Si se recuperan sus
  ventas en otro equipo, quedan esperando el turno, que nunca llega a la nube.
