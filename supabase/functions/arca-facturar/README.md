# arca-facturar

Función de servidor que pide el CAE a ARCA para las facturas pendientes (`public.invoices`).
Plan y reglas: `docs/decisiones/facturacion-arca.md`.

- `run.ts`: la corrida (lease, ticket, numeración, reintentos). No usa nada de Deno: se prueba
  con Vitest (`arca.test.ts`) contra un ARCA simulado.
- `wsaa.ts`, `wsfe.ts`, `xml.ts`: los sobres SOAP y la lectura de las respuestas.
- `sign.ts`: firma CMS del pedido de ticket con node-forge (la prueba la verifica con OpenSSL).
- `index.ts`: la entrada en Deno: secretos, cliente de Supabase con la clave de servicio y permisos.

## Para probar en homologación (cuando esté el certificado)

1. Cargar los secretos `ARCA_HOMO_CERT`, `ARCA_HOMO_KEY` y `ARCA_CRON_SECRET`.
2. `supabase functions deploy arca-facturar`.
3. En Administración → Facturación, cargar CUIT y punto de venta, entorno «Prueba», y activar.
4. Hacer una venta y llamar a la función (`POST` con `x-arca-cron`). La factura tiene que pasar a
   «Facturada» con número y CAE.

Las direcciones de los servicios están en `run.ts` (`ENDPOINTS`). Son las de siempre de AFIP y
conviene confirmarlas con la documentación vigente de ARCA antes de pasar a producción.
