import { describe, expect, it } from "vitest";
import type { QueuedOperation } from "../../shared/offline/types";
import { summarizeShift } from "./shiftSummary";

const sale = (shiftId: string, paymentMethod: string, totalAmount: number, synced = true): QueuedOperation => ({
  localId: crypto.randomUUID(), deviceId: "d", kind: "sale", createdAt: new Date().toISOString(),
  payload: { shiftId, paymentMethod, totalAmount, items: [] },
  ...(synced ? { syncedAt: new Date().toISOString() } : {})
});

describe("summarizeShift (RF-32)", () => {
  it("separa el total por medio de pago y cuenta lo pendiente", () => {
    const summary = summarizeShift([
      sale("t1", "cash", 1000.1),
      sale("t1", "cash", 0.2, false),
      sale("t1", "transfer", 2500),
      sale("t1", "credit", 700),
      sale("otro-turno", "cash", 99999),
      { localId: "x", deviceId: "d", kind: "credit_movement", createdAt: "", payload: { amount: 5 } }
    ], "t1");

    expect(summary.byMethod.cash).toEqual({ count: 2, total: 1000.3 });
    expect(summary.byMethod.transfer.total).toBe(2500);
    expect(summary.byMethod.qr.count).toBe(0);
    expect(summary.byMethod.credit.total).toBe(700);
    expect(summary.total).toBe(4200.3);
    expect(summary.salesCount).toBe(4);
    expect(summary.pendingSync).toBe(1);
  });

  it("con las ventas de la nube cuenta también las de otro equipo y no las anuladas", () => {
    const enviada = sale("t1", "cash", 500);
    const pendiente = sale("t1", "cash", 300, false);
    const summary = summarizeShift([enviada, pendiente, sale("t1", "qr", 50)], "t1", [
      { local_id: enviada.localId, payment_method: "cash", total_amount: "500.00", status: "closed" },
      { local_id: "otro-equipo", payment_method: "cash", total_amount: "1500.00", status: "closed" },
      { local_id: "anulada", payment_method: "transfer", total_amount: "900.00", status: "voided" }
    ]);

    // 500 y 1500 de la nube + 300 sin enviar; la de QR ya enviada y ausente en la nube no se cuenta dos veces.
    expect(summary.byMethod.cash).toEqual({ count: 3, total: 2300 });
    expect(summary.byMethod.transfer.count).toBe(0);
    expect(summary.byMethod.qr.count).toBe(0);
    expect(summary.salesCount).toBe(3);
    expect(summary.pendingSync).toBe(1);
  });

  it("una venta sin enviar que ya llegó a la nube no se cuenta dos veces", () => {
    const enCamino = sale("t1", "cash", 700, false);
    const summary = summarizeShift([enCamino], "t1", [
      { local_id: enCamino.localId, payment_method: "cash", total_amount: 700, status: "closed" }
    ]);
    expect(summary.byMethod.cash).toEqual({ count: 1, total: 700 });
    expect(summary.pendingSync).toBe(1);
  });
});
