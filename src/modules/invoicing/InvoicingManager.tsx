import { type FormEvent, useCallback, useEffect, useState } from "react";
import { getSupabase } from "../../shared/supabase/client";
import { useBranch } from "../../shared/branch/BranchContext";
import { Badge, Button, Message, Options, SelectField, TextField } from "../../shared/ui";
import { formatDayTime } from "../../shared/format/date";
import { formatMoney } from "../pos/money";
import {
  EMPTY_FISCAL_FORM, fiscalFormFrom, fiscalFormProblem, fiscalRow, invoiceStatusView, voucherLabel,
  type FiscalEnvironment, type FiscalForm, type TaxCondition
} from "./invoicingRules";

type InvoiceRow = {
  id: string;
  status: string;
  voucher_type: number;
  point_of_sale: number;
  voucher_number: number | null;
  total_amount: number;
  last_error: string | null;
  created_at: string;
  environment: string;
};

/**
 * Facturación electrónica ARCA: los datos fiscales de cada sucursal y las facturas que van dejando
 * las ventas. Las emite la función de servidor arca-facturar (supabase/functions), que necesita el
 * certificado de ARCA cargado como secreto (docs/decisiones/facturacion-arca.md).
 */
export function InvoicingManager() {
  return (
    <div className="pila">
      <Message tone="aviso">
        Falta cargar el certificado de ARCA en el servidor. Hasta entonces, si activás la facturación, cada venta deja
        su factura pendiente y no se emite: seguí facturando como hasta ahora.
      </Message>
      <FiscalSettingsCard />
      <InvoicesList />
    </div>
  );
}

function FiscalSettingsCard() {
  const { branches, workingBranchId } = useBranch();
  const [branchId, setBranchId] = useState("");
  const [form, setForm] = useState<FiscalForm | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");

  useEffect(() => {
    if (!branchId) setBranchId(workingBranchId ?? branches[0]?.id ?? "");
  }, [branchId, workingBranchId, branches]);

  useEffect(() => {
    if (!branchId) return;
    let current = true;
    setForm(null);
    setError("");
    void getSupabase().from("fiscal_settings")
      .select("enabled, cuit, tax_condition, point_of_sale, environment")
      .eq("branch_id", branchId).maybeSingle()
      .then(({ data, error: err }) => {
        if (!current) return;
        if (err) setError(`No se pudieron cargar los datos fiscales: ${err.message}`);
        setForm(fiscalFormFrom(data));
      });
    return () => { current = false; };
  }, [branchId]);

  const set = (patch: Partial<FiscalForm>) => { setSaved(""); setForm((prev) => ({ ...(prev ?? EMPTY_FISCAL_FORM), ...patch })); };
  const problem = form ? fiscalFormProblem(form) : null;
  const branchName = branches.find((b) => b.id === branchId)?.name ?? "la sucursal";

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!form || problem) return;
    setBusy(true);
    setError("");
    const { error: err } = await getSupabase().from("fiscal_settings").upsert(fiscalRow(branchId, form), { onConflict: "branch_id" });
    setBusy(false);
    if (err) return setError(`No se pudo guardar: ${err.message}`);
    setSaved(form.enabled ? `${branchName} factura desde ahora: cada venta deja su factura pendiente.` : `Datos fiscales de ${branchName} guardados.`);
  }

  return (
    <section className="carta pila" aria-labelledby="datos-fiscales">
      <div className="pila pila--s">
        <h3 className="titulo-seccion" id="datos-fiscales">Datos fiscales</h3>
        <p className="cuerpo-s suave">Uno por sucursal. El punto de venta es el de web services que se da de alta en ARCA, no el de Comprobantes en línea.</p>
      </div>
      {branches.length > 1 && (
        <SelectField label="Sucursal" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
          {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </SelectField>
      )}
      {error && <Message tone="error">{error}</Message>}
      {!form ? <span className="esqueleto" aria-label="Cargando…" /> : (
        <form className="pila" onSubmit={save}>
          <div className="form-fila">
            <TextField label="CUIT" inputMode="numeric" autoComplete="off" placeholder="20-12345678-6" value={form.cuit}
              onChange={(e) => set({ cuit: e.target.value })} />
            <TextField label="Punto de venta" inputMode="numeric" numeric placeholder="3" value={form.pointOfSale}
              onChange={(e) => set({ pointOfSale: e.target.value })} />
          </div>
          <Options<TaxCondition> name="condicion-fiscal" legend="Condición fiscal" showLegend variant="segmento" value={form.taxCondition}
            onChange={(taxCondition) => set({ taxCondition })}
            options={[{ value: "monotributo", label: "Monotributo (Factura C)" }, { value: "responsable_inscripto", label: "Responsable inscripto (Factura B)" }]} />
          <Options<FiscalEnvironment> name="entorno-fiscal" legend="Entorno de ARCA" showLegend variant="segmento" value={form.environment}
            onChange={(environment) => set({ environment })}
            options={[{ value: "homologacion", label: "Prueba (homologación)" }, { value: "produccion", label: "Producción" }]} />
          <label className="casilla">
            <input type="checkbox" checked={form.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
            Facturar las ventas de {branchName}
          </label>
          {problem && <Message tone="error">{problem}</Message>}
          {saved && <Message tone="exito">{saved}</Message>}
          <div className="fila"><Button type="submit" icon="check" loading={busy} disabled={Boolean(problem)}>Guardar datos fiscales</Button></div>
        </form>
      )}
    </section>
  );
}

function InvoicesList() {
  const { filterId } = useBranch();
  const [rows, setRows] = useState<InvoiceRow[] | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");

  const load = useCallback(async () => {
    let query = getSupabase().from("invoices")
      .select("id, status, voucher_type, point_of_sale, voucher_number, total_amount, last_error, created_at, environment")
      .order("created_at", { ascending: false })
      .limit(50);
    if (filterId) query = query.eq("branch_id", filterId);
    const { data, error: err } = await query;
    if (err) return setError(`No se pudieron cargar las facturas: ${err.message}`);
    setError("");
    setRows((data ?? []) as InvoiceRow[]);
  }, [filterId]);

  useEffect(() => { void load(); }, [load]);

  const [running, setRunning] = useState(false);
  const hasPending = (rows ?? []).some((row) => row.status === "pending");

  /** Llama a la función de servidor sin esperar al cron (por ejemplo, para probar en homologación). */
  async function emitNow() {
    setSaved("");
    setError("");
    setRunning(true);
    const { data, error: err } = await getSupabase().functions.invoke<{ authorized?: number; rejected?: number; retried?: number; skipped?: string }>("arca-facturar");
    // Primero se recarga la lista: load() limpia el error, y antes borraba el aviso de que la
    // función no respondió (el botón parecía no hacer nada).
    await load();
    setRunning(false);
    if (err) setError(`No se pudo hablar con la función de facturación: ${err.message}`);
    else if (data?.skipped) setSaved("Ya hay una emisión en curso. Probá de nuevo en un minuto.");
    else setSaved(`Emitidas: ${data?.authorized ?? 0}. Rechazadas: ${data?.rejected ?? 0}. Para reintentar: ${data?.retried ?? 0}.`);
  }

  async function retry(row: InvoiceRow) {
    setSaved("");
    const { error: err } = await getSupabase().rpc("retry_invoice", { p_invoice_id: row.id });
    if (err) return setError(`No se pudo reenviar: ${err.message}`);
    setSaved("La factura volvió a la cola.");
    await load();
  }

  return (
    <section className="carta carta--sin-relleno" aria-labelledby="ultimas-facturas">
      <div className="carta__cabecera">
        <h3 className="titulo-seccion" id="ultimas-facturas">Últimas facturas</h3>
        {hasPending && <Button variant="secundario" size="compacto" icon="refresh" loading={running} onClick={() => void emitNow()}>Emitir pendientes ahora</Button>}
      </div>
      {error && <div className="relleno"><Message tone="error">{error}</Message></div>}
      {saved && <div className="relleno"><Message tone="exito">{saved}</Message></div>}
      {rows === null ? (error ? null : <span className="esqueleto" aria-label="Cargando…" />) : rows.length === 0 ? (
        <p className="meta relleno">Todavía no hay facturas. Aparecen acá cuando una sucursal factura y hace una venta.</p>
      ) : (
        <div className="tabla-marco">
          <table className="tabla tabla--compacta">
            <thead>
              <tr><th>Fecha</th><th>Comprobante</th><th className="num">Total</th><th>Estado</th><th className="acciones"><span className="sr">Reenviar</span></th></tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const status = invoiceStatusView(row.status);
                return (
                  <tr key={row.id}>
                    <td className="cifra">{formatDayTime(row.created_at)}</td>
                    <td>
                      {voucherLabel(row.voucher_type, row.point_of_sale, row.voucher_number)}
                      {row.environment === "homologacion" && <span className="meta"> · prueba</span>}
                      {row.last_error && <div className="meta">{row.last_error}</div>}
                    </td>
                    <td className="num">{formatMoney(Number(row.total_amount))}</td>
                    <td><Badge tone={status.tone}>{status.text}</Badge></td>
                    <td className="acciones">
                      {row.status === "rejected" && <Button variant="fantasma" size="compacto" onClick={() => void retry(row)}>Reenviar</Button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
