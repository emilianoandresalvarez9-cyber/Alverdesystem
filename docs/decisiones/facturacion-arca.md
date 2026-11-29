# Facturación electrónica ARCA

Decisión del dueño (29/11/2026): **integración propia** con los web services de ARCA, sin proveedor
intermedio. El plan completo, con lo que tiene que tramitar el dueño, está en el documento
«Facturación electrónica ARCA en Alverde System» del proyecto.

## Etapas

| Etapa | Qué trae | Necesita |
|---|---|---|
| 1 | `fiscal_settings`, `invoices`, factura pendiente por venta, sección Administración → Facturación | Nada de ARCA |
| 2 (código listo, sin probar contra ARCA) | Función de servidor `arca-facturar`: WSAA (ticket de acceso) y WSFEv1 (`FECompUltimoAutorizado`, `FECAESolicitar`, `FECompConsultar`) contra homologación | Certificado de homologación y punto de venta de web services |
| 3 | Comprobante en PDF con el QR de ARCA; nota de crédito al anular una venta facturada | Etapa 2 |
| 4 | Producción, primero en una sola caja | Certificado de producción |
| 5 | Contingencia sin internet (CAEA), si hace falta | Etapa 4 |

## Reglas que ya fija la etapa 1

- Una factura por venta (`invoices.sale_id` único). La crea la base al entrar la venta, en la misma
  transacción, sólo si la sucursal tiene la facturación activada.
- Desde el navegador nadie escribe en `invoices`: CAE y número los pone la función de servidor con la
  clave de servicio. El personal activo lee las de su sucursal; administración, todas.
- Monotributo emite Factura C (código 11); responsable inscripto, Factura B (código 6) a consumidor final.
- Número único por entorno, punto de venta y tipo de comprobante.
- Anular una venta con la factura pendiente o rechazada la cancela. Si ya tiene CAE no se toca: la
  corrección es una nota de crédito (etapa 3).
- El certificado y la clave privada viven sólo como secretos de la función de servidor; nunca en el
  repositorio ni en el navegador.

## Etapa 2: cómo quedó

- `supabase/functions/arca-facturar/`: la corrida está en `run.ts` y se prueba con Vitest contra un
  ARCA simulado (numeración correlativa, respuesta perdida, número tomado por otro, rechazo, sin
  certificado). La firma CMS se verifica con OpenSSL en la prueba.
- Migración `20261129210000_facturacion_servidor.sql`: ticket de WSAA, una corrida a la vez, los
  cambios de estado como funciones que sólo ejecuta `service_role`, y una factura emitida no cambia.
- Sólo Factura C. La Factura B necesita la alícuota de IVA de cada producto, que hoy no existe.
- Falta: certificado de homologación, desplegar la función, programar el cron y probar 50 facturas.
