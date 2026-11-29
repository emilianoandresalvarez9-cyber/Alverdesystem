import type { QueuedOperation } from "../../shared/offline/types";
import { sumMoney } from "./money";
import { PAYMENT_METHODS, type PaymentMethod, type SalePayload } from "./types";

export type ShiftSummary = {
  byMethod: Record<PaymentMethod, { count: number; total: number }>;
  total: number;
  salesCount: number;
  pendingSync: number;
};

/** Una venta del turno tal como está en la nube. */
export type ServerSale = { local_id: string | null; payment_method: string; total_amount: number | string; status: string };

/**
 * RF-32 · Totales del turno por medio de pago, calculados desde la cola local del dispositivo.
 * Funciona sin conexión: toda venta de este puesto pasa primero por la cola (RF-35).
 *
 * Con las ventas de la nube (`serverSales`), cuentan esas más lo que este equipo todavía no
 * envió. Así el resumen sale bien aunque el turno se haya retomado en otro equipo (las ventas
 * del primero no están en esta cola) y no suma las ventas que administración anuló. Antes, en
 * ese caso, el cierre mostraba «Sobran» todo el efectivo contado (prueba en local del 29/11).
 */
export function summarizeShift(operations: QueuedOperation[], shiftId: string, serverSales?: readonly ServerSale[]): ShiftSummary {
  const byMethod = Object.fromEntries(
    PAYMENT_METHODS.map((method) => [method, { count: 0, total: 0 }])
  ) as ShiftSummary["byMethod"];
  let pendingSync = 0;
  let salesCount = 0;

  const add = (method: string, amount: number) => {
    if (!(method in byMethod)) return;
    const bucket = byMethod[method as PaymentMethod];
    bucket.count += 1;
    bucket.total = sumMoney([bucket.total, amount]);
    salesCount += 1;
  };

  const inCloud = new Set<string>();
  for (const sale of serverSales ?? []) {
    if (sale.local_id) inCloud.add(sale.local_id);
    if (sale.status !== "voided") add(sale.payment_method, Number(sale.total_amount));
  }

  for (const operation of operations) {
    if (operation.kind !== "sale") continue;
    const payload = operation.payload as unknown as Partial<SalePayload>;
    if (payload.shiftId !== shiftId || !payload.paymentMethod || !(payload.paymentMethod in byMethod)) continue;

    if (!operation.syncedAt) pendingSync += 1;
    // Con la nube a la vista, lo enviado ya está contado (o anulado) desde ahí.
    if (serverSales && (operation.syncedAt || inCloud.has(operation.localId))) continue;
    add(payload.paymentMethod, Number(payload.totalAmount ?? 0));
  }

  return {
    byMethod,
    total: sumMoney(PAYMENT_METHODS.map((method) => byMethod[method].total)),
    salesCount,
    pendingSync
  };
}
