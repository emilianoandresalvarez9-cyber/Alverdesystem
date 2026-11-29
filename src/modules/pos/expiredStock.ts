import type { AppSupabaseClient } from "../../shared/supabase/client";
import type { CartLine } from "./types";

export interface LotExpiryRow {
  presentation_id: string | null;
  branch_id: string | null;
  current_quantity: number | null;
  effective_expiry_date: string | null;
}

/** «2026-11-07» → «07/11/2026», sin pasar por Date para no correr el día por la zona horaria. */
function shortDate(iso: string): string {
  const [year, month, day] = iso.slice(0, 10).split("-");
  return `${day}/${month}/${year}`;
}

/**
 * Presentaciones con stock en un lote ya vencido, con la fecha más vieja de cada una.
 * `today` es la fecha local «AAAA-MM-DD»: un lote que vence hoy todavía no está vencido.
 */
export function expiredByPresentation(rows: LotExpiryRow[], branchId: string | null, today: string): Map<string, string> {
  const expired = new Map<string, string>();
  for (const row of rows) {
    if (!row.presentation_id || !row.effective_expiry_date) continue;
    if (branchId && row.branch_id !== branchId) continue;
    if (Number(row.current_quantity ?? 0) <= 0) continue;
    const date = row.effective_expiry_date.slice(0, 10);
    if (date >= today) continue;
    const known = expired.get(row.presentation_id);
    if (!known || date < known) expired.set(row.presentation_id, date);
  }
  return expired;
}

/** El aviso de la caja para lo que hay en el ticket, o null si nada está vencido. */
export function expiredNotice(lines: CartLine[], expired: Map<string, string>): string | null {
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const line of lines) {
    const id = line.entry.presentationId;
    const date = expired.get(id);
    if (!date || seen.has(id)) continue;
    seen.add(id);
    parts.push(`${line.entry.productName} (venció el ${shortDate(date)})`);
  }
  if (parts.length === 0) return null;
  return `Hay stock vencido de ${parts.join(", ")}. Mirá la fecha del envase antes de entregarlo.`;
}

export function localToday(now: Date = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

/**
 * Lotes vencidos de lo que está en el ticket. No filtra por `status`: «closed» es el envase
 * sin abrir (lo normal en la góndola), no un lote dado de baja; lo agotado sale por cantidad. Sin conexión o si la consulta falla devuelve un
 * mapa vacío: el aviso es una ayuda, no frena la venta.
 */
export async function loadExpiredStock(
  client: AppSupabaseClient, presentationIds: string[], branchId: string | null, today: string
): Promise<Map<string, string>> {
  if (presentationIds.length === 0) return new Map();
  const { data, error } = await client
    .from("employee_stock_lots")
    .select("presentation_id, branch_id, current_quantity, effective_expiry_date")
    .in("presentation_id", presentationIds);
  if (error || !data) return new Map();
  return expiredByPresentation(data, branchId, today);
}
