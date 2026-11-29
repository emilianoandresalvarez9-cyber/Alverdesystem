import { getSupabase } from "../../shared/supabase/client";
import { allOperations, readSetting, writeSetting } from "../../shared/offline/queue";
import { registerPreSyncStep, synchronizePendingOperations } from "../../shared/offline/sync";
import { backupService } from "../../shared/backup/backupService";
import { fetchAllPages } from "../../shared/supabase/paging";
import { summarizeShift, type ServerSale, type ShiftSummary } from "./shiftSummary";
import type { CurrentShift } from "./types";

const REGISTER_KEY = "pos-register";
const SHIFT_KEY = "pos-current-shift";
const shiftKey = (userId: string) => `${SHIFT_KEY}:${userId}`;

export type RegisterOption = { id: string; name: string; branchName: string; branchId?: string };

/** Caja asignada a este dispositivo (se elige una vez por equipo). */
export async function assignedRegister(): Promise<RegisterOption | undefined> {
  return readSetting<RegisterOption>(REGISTER_KEY);
}

export async function assignRegister(register: RegisterOption): Promise<void> {
  await writeSetting(REGISTER_KEY, register);
}

/** Cajas activas; con sucursal, solo las de esa sucursal (RF-66: el empleado ve las de la suya). */
export async function listRegisters(branchId: string | null = null): Promise<RegisterOption[]> {
  let query = getSupabase()
    .from("registers")
    .select("id, name, archived_at, branch_id, branch:branches(name)")
    .is("archived_at", null)
    .order("name");
  if (branchId) query = query.eq("branch_id", branchId);
  const { data, error } = await query;
  if (error) throw new Error(`No se pudieron cargar las cajas: ${error.message}`);
  return (data ?? []).map((row) => {
    const branch = row.branch as unknown as { name: string } | { name: string }[] | null;
    const branchName = Array.isArray(branch) ? branch[0]?.name ?? "" : branch?.name ?? "";
    return { id: row.id as string, name: row.name as string, branchName, branchId: row.branch_id as string };
  });
}

export async function currentShift(userId: string): Promise<CurrentShift | undefined> {
  if (!userId) return undefined;
  return readSetting<CurrentShift>(shiftKey(userId));
}

/**
 * Abre el turno. Se guarda primero en el dispositivo (así se puede vender sin conexión) y se
 * crea en la nube apenas haya red; las ventas lo referencian, por eso la sincronización lo
 * persiste antes de enviar la cola.
 */
export async function openShift(register: RegisterOption, initialBalance: number, userId: string): Promise<CurrentShift> {
  const existing = await currentShift(userId);
  if (existing) return existing;

  const resumed = await findOwnOpenShift(register);
  const shift: CurrentShift = resumed ?? {
    id: crypto.randomUUID(),
    ownerUserId: userId,
    registerId: register.id,
    registerName: register.name,
    ...(register.branchId ? { branchId: register.branchId } : {}),
    openedAt: new Date().toISOString(),
    initialBalance,
    persisted: false
  };
  await writeSetting(shiftKey(userId), shift);
  if (!shift.persisted) {
    try {
      await persistShift();
    } catch (error) {
      // La base rechazó el turno recién abierto (caja de otra sucursal, caja ocupada…). Todavía no
      // tiene ventas: se descarta en el equipo para no quedar trabado con un turno que nunca va a
      // existir en la nube. Sin conexión no llega acá: persistShift no intenta y el turno sigue.
      if (!resumed) await writeSetting(shiftKey(userId), undefined);
      throw error;
    }
  }
  return (await currentShift(userId)) ?? shift;
}

/** Si la cajera dejó un turno abierto en esta caja (por ejemplo, se cortó la luz), lo retoma. */
async function findOwnOpenShift(register: RegisterOption): Promise<CurrentShift | undefined> {
  if (!navigator.onLine) return undefined;
  const { data: auth } = await getSupabase().auth.getUser();
  if (!auth.user) return undefined;
  const { data, error } = await getSupabase()
    .from("cash_shifts")
    .select("id, opened_at, initial_balance")
    .eq("register_id", register.id)
    .eq("user_id", auth.user.id)
    .eq("status", "open")
    .maybeSingle();
  // E-04: si la consulta falla no se sabe si ya hay un turno propio abierto. Abrir uno nuevo
  // terminaba en «la caja ya tiene un turno abierto de otra persona» siendo de ella misma.
  if (error) throw new Error(`No se pudo comprobar si ya tenés un turno abierto en ${register.name}: ${error.message}. Probá de nuevo.`);
  if (!data) return undefined;
  return {
    id: data.id as string,
    ownerUserId: auth.user.id,
    registerId: register.id,
    registerName: register.name,
    ...(register.branchId ? { branchId: register.branchId } : {}),
    openedAt: data.opened_at as string,
    initialBalance: Number(data.initial_balance),
    persisted: true
  };
}

/** Crea en la nube el turno abierto sin conexión. Idempotente. */
export async function persistShift(): Promise<void> {
  const { data: auth } = await getSupabase().auth.getUser();
  if (!auth.user) return;
  const shift = await currentShift(auth.user.id);
  if (!shift || shift.persisted || !navigator.onLine) return;

  if (shift.ownerUserId && shift.ownerUserId !== auth.user.id) return;

  const { error } = await getSupabase().from("cash_shifts").upsert(
    {
      id: shift.id,
      register_id: shift.registerId,
      user_id: auth.user.id,
      opened_at: shift.openedAt,
      initial_balance: shift.initialBalance
    },
    { onConflict: "id", ignoreDuplicates: true }
  );
  if (error) {
    const message = error.code === "23505"
      ? `La ${shift.registerName} ya tiene un turno abierto de otra persona. Pedile que lo cierre o avisale a la administradora.`
      : `No se pudo registrar el turno: ${error.message}`;
    await writeSetting(shiftKey(auth.user.id), { ...shift, ownerUserId: auth.user.id, persisted: false, persistError: message });
    throw new Error(message);
  }
  const { persistError: _cleared, ...cleanShift } = shift;
  await writeSetting(shiftKey(auth.user.id), { ...cleanShift, ownerUserId: auth.user.id, persisted: true });
}

registerPreSyncStep(persistShift);

/** Ventas del turno en la nube; sin conexión, o si falla la lectura, null (se usa sólo la cola local). */
async function cloudSales(shift: CurrentShift): Promise<ServerSale[] | null> {
  if (!navigator.onLine || !shift.persisted) return null;
  try {
    return await fetchAllPages((from, to) => getSupabase().from("sales")
      .select("local_id, payment_method, total_amount, status").eq("shift_id", shift.id).order("id").range(from, to));
  } catch {
    return null;
  }
}

export async function shiftSummary(shift: CurrentShift): Promise<ShiftSummary> {
  const [operations, server] = await Promise.all([allOperations(), cloudSales(shift)]);
  return summarizeShift(operations, shift.id, server ?? undefined);
}

export type CloseResult =
  | { closed: true; summary: ShiftSummary; expectedCash: number; countedCash: number | null; countedNotSaved?: boolean; backupError?: string }
  | { closed: false; summary: ShiftSummary; reason: string };

/**
 * Cierre de caja (RF-32, RF-41): envía la cola, calcula totales por medio de pago, guarda el
 * efectivo contado si se cargó, cierra el
 * turno en la nube y descarga el respaldo. Sin conexión no se cierra: las ventas siguen a salvo
 * en el dispositivo y el turno queda abierto hasta poder enviarlas.
 */
export async function closeShift(userId: string, countedCash: number | null = null): Promise<CloseResult> {
  const shift = await currentShift(userId);
  if (!shift) throw new Error("No hay un turno abierto en este equipo.");

  // Cerrar turno es una acción explícita: permite reintentar con el mismo localId las ventas
  // rechazadas antes, por si ya se reparó el registro remoto que faltaba.
  await synchronizePendingOperations({ retryRejected: true });
  const summary = await shiftSummary(shift);
  const refreshed = await currentShift(userId);

  if (!navigator.onLine) {
    return { closed: false, summary, reason: "Para cerrar el turno hace falta conexión. Las ventas siguen guardadas en este equipo." };
  }
  if (!refreshed?.persisted) {
    return {
      closed: false,
      summary,
      reason: refreshed?.persistError
        ? `${refreshed.persistError} Las ventas siguen guardadas en este equipo.`
        : "Para cerrar el turno hace falta conexión. Las ventas siguen guardadas en este equipo."
    };
  }
  if (summary.pendingSync > 0) {
    const rejectedSale = (await allOperations()).find((operation) => {
      if (operation.kind !== "sale" || operation.syncedAt || operation.retryable !== false) return false;
      return (operation.payload as { shiftId?: string }).shiftId === shift.id;
    });
    const detail = rejectedSale?.failureMessage
      ? ` Supabase la rechazó (${rejectedSale.failureCode ?? "sin código"}): ${rejectedSale.failureMessage}. La operación sigue guardada en este equipo; corregí la referencia/dato indicado y volvé a cerrar para reintentarla.`
      : " Revisá la sincronización; la operación sigue guardada en este equipo y no se descartó.";
    return {
      closed: false,
      summary,
      reason: `Quedan ${summary.pendingSync} venta(s) sin enviar.${detail}`
    };
  }

  // La base pone la hora de cierre y calcula el efectivo esperado con las ventas del turno
  // (guard_cash_shift); el número que se muestra es el que quedó guardado. El cálculo local
  // sólo se usa si la base todavía no tiene ese control.
  const localExpected = shift.initialBalance + summary.byMethod.cash.total;
  const { data: closedRow, error } = await getSupabase()
    .from("cash_shifts")
    // El contado va sólo si se escribió: un cierre sin contar no depende de esa columna.
    .update({ status: "closed", closed_at: new Date().toISOString(), final_balance: localExpected, ...(countedCash === null ? {} : { counted_cash: countedCash }) })
    .eq("id", shift.id)
    .select("final_balance, counted_cash")
    .maybeSingle();
  if (error) return { closed: false, summary, reason: `No se pudo cerrar el turno: ${error.message}` };
  // Sin fila (por ejemplo, administración ya lo cerró) se libera la caja igual, como antes.
  const expectedCash = closedRow?.final_balance == null ? localExpected : Number(closedRow.final_balance);
  // Si el turno ya estaba cerrado (no volvió fila) el contado no quedó guardado: se avisa.
  const countedNotSaved = countedCash !== null && (closedRow?.counted_cash == null || Number(closedRow.counted_cash) !== countedCash);

  let backupError: string | undefined;
  try {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    await backupService.downloadBackup(`cierre_${shift.registerName}_${stamp}.json`);
  } catch (error) {
    backupError = error instanceof Error ? error.message : "No se pudo generar el respaldo.";
  }

  await writeSetting(shiftKey(userId), undefined);
  return { closed: true, summary, expectedCash, countedCash, ...(countedNotSaved ? { countedNotSaved } : {}), ...(backupError ? { backupError } : {}) };
}
