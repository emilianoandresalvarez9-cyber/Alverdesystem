import { type FormEvent, useCallback, useEffect, useState } from "react";
import { getSupabase } from "../../shared/supabase/client";
import { useBranch } from "../../shared/branch/BranchContext";
import { Badge, Button, Message, Modal, TextField } from "../../shared/ui";
import { formatDayTime } from "../../shared/format/date";
import { formatMoney } from "../pos/money";
import { cashDifference, parseCountedCash } from "../pos/cashCount";

export type ShiftRow = {
  id: string;
  status: string;
  opened_at: string;
  closed_at: string | null;
  initial_balance: number;
  final_balance: number | null;
  counted_cash: number | null;
  registers: { name: string } | null;
  profiles: { display_name: string } | null;
};

/** Qué dice la columna Diferencia: sin contar, coincide, o cuánto sobra o falta. */
export function shiftDifference(row: Pick<ShiftRow, "status" | "final_balance" | "counted_cash">): { text: string; tone: "neutro" | "exito" | "aviso" } {
  if (row.status !== "closed") return { text: "Abierto", tone: "neutro" };
  if (row.counted_cash == null || row.final_balance == null) return { text: "Sin contar", tone: "neutro" };
  const diff = cashDifference(Number(row.final_balance), Number(row.counted_cash));
  if (diff.kind === "coincide") return { text: "Coincide", tone: "exito" };
  return { text: `${diff.kind === "falta" ? "Faltan" : "Sobran"} ${formatMoney(diff.amount)}`, tone: "aviso" };
}

/**
 * Últimos 30 turnos de caja: el efectivo que la base esperaba, el que contó quien cerró y la
 * diferencia. Administración corrige el contado si se anotó mal; la corrección queda en
 * Trazabilidad (audit_cash_shift_corrections).
 */
export function ShiftsHistory() {
  const [shifts, setShifts] = useState<ShiftRow[] | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [editing, setEditing] = useState<ShiftRow | null>(null);
  const { filterId } = useBranch();

  const load = useCallback(async () => {
    let query = getSupabase()
      .from("cash_shifts")
      .select("id, status, opened_at, closed_at, initial_balance, final_balance, counted_cash, registers!inner(name, branch_id), profiles(display_name)")
      .order("opened_at", { ascending: false })
      .limit(30);
    if (filterId) query = query.eq("registers.branch_id", filterId);
    const { data, error: err } = await query;
    if (err) setError(err.message);
    else setShifts((data ?? []) as unknown as ShiftRow[]);
  }, [filterId]);

  useEffect(() => { void load(); }, [load]);

  return (
    <section className="carta carta--sin-relleno" aria-labelledby="turnos-caja">
      <div className="carta__cabecera"><h3 className="titulo-seccion" id="turnos-caja">Turnos de caja</h3></div>
      {error && <div className="relleno"><Message tone="error">{error}</Message></div>}
      {saved && <div className="relleno"><Message tone="exito">{saved}</Message></div>}
      {shifts === null ? <span className="esqueleto" aria-label="Cargando…" /> : shifts.length === 0 ? <p className="meta relleno">Todavía no hay turnos.</p> : (
        <div className="tabla-marco">
          <table className="tabla tabla--compacta">
            <thead>
              <tr><th>Caja</th><th>Quién</th><th>Cierre</th><th className="num">Esperado</th><th className="num">Contado</th><th>Diferencia</th><th className="acciones"><span className="sr">Corregir</span></th></tr>
            </thead>
            <tbody>
              {shifts.map((s) => {
                const diff = shiftDifference(s);
                const register = s.registers?.name ?? "Caja";
                return (
                  <tr key={s.id}>
                    <td>{register}</td>
                    <td>{s.profiles?.display_name ?? "—"}</td>
                    <td className="cifra">{s.closed_at ? formatDayTime(s.closed_at) : `Abrió ${formatDayTime(s.opened_at)}`}</td>
                    <td className="num">{s.final_balance == null ? "—" : formatMoney(Number(s.final_balance))}</td>
                    <td className="num fuerte">{s.counted_cash == null ? "—" : formatMoney(Number(s.counted_cash))}</td>
                    <td><Badge tone={diff.tone}>{diff.text}</Badge></td>
                    <td className="acciones">
                      {s.status === "closed" && (
                        <Button variant="fantasma" size="compacto" onClick={() => { setSaved(""); setEditing(s); }}
                          aria-label={`Corregir el efectivo contado de ${register}, ${s.closed_at ? formatDayTime(s.closed_at) : ""}`}>Corregir</Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {editing && (
        <CorrectCountedDialog shift={editing} onCancel={() => setEditing(null)}
          onSaved={async (message) => { setEditing(null); setSaved(message); await load(); }} />
      )}
    </section>
  );
}

export function CorrectCountedDialog({ shift, onCancel, onSaved }: {
  shift: ShiftRow; onCancel: () => void; onSaved: (message: string) => void | Promise<void>;
}) {
  const [text, setText] = useState(shift.counted_cash == null ? "" : String(shift.counted_cash));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const value = parseCountedCash(text);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (value === undefined) return;
    setBusy(true);
    setError("");
    const { data, error: err } = await getSupabase().from("cash_shifts").update({ counted_cash: value }).eq("id", shift.id).select("id").maybeSingle();
    setBusy(false);
    if (err) return setError(err.message);
    if (!data) return setError("No se pudo guardar: el turno no se encontró o no tenés permiso.");
    await onSaved(value === null ? "Se borró el efectivo contado del turno." : `Efectivo contado corregido: ${formatMoney(value)}.`);
  }

  return (
    <Modal open title="Corregir el efectivo contado" onClose={onCancel}
      subtitle={<>{shift.registers?.name ?? "Caja"} · {shift.closed_at ? formatDayTime(shift.closed_at) : ""} · esperado <span className="cifra">{shift.final_balance == null ? "—" : formatMoney(Number(shift.final_balance))}</span></>}
      footer={<>
        <Button variant="fantasma" onClick={onCancel}>Cancelar</Button>
        <Button type="submit" form="corregir-contado" icon="check" loading={busy} disabled={value === undefined}>Guardar corrección</Button>
      </>}>
      <form id="corregir-contado" className="pila" onSubmit={save}>
        <TextField label="Efectivo contado" inputMode="decimal" numeric placeholder="Vacío: sin contar"
          help="El esperado no se cambia: lo calcula la base con las ventas del turno. La corrección queda en Trazabilidad."
          value={text} onChange={(e) => setText(e.target.value)}
          error={value === undefined ? "Escribí el importe en pesos, sin puntos de miles." : undefined} />
        {error && <Message tone="error">{error}</Message>}
      </form>
    </Modal>
  );
}
