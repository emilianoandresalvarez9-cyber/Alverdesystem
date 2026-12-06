import { describe, expect, it } from "vitest";
import type { QueuedOperation } from "../../shared/offline/types";
import { exceedsLimit, filterAccounts, movementDelta, pendingDeltas, withPending, movementNote } from "./balance";
import type { CustomerAccount } from "./types";

const account = (over: Partial<CustomerAccount>): CustomerAccount => ({
  id: "c1", name: "Marta Gómez", phone: "11 5555-0000", credit_limit: null, active: true, balance: 0, last_movement_at: null, ...over
});
const op = (kind: QueuedOperation["kind"], payload: Record<string, unknown>, synced = false): QueuedOperation => ({
  localId: crypto.randomUUID(), deviceId: "d", kind, createdAt: "", payload, ...(synced ? { syncedAt: "x" } : {})
});

describe("saldo de fiado (RF-46, RF-48)", () => {
  it("cargo suma, abono resta, ajuste según el sentido", () => {
    expect(movementDelta({ movementKind: "charge", amount: 100 })).toBe(100);
    expect(movementDelta({ movementKind: "payment", amount: 100 })).toBe(-100);
    expect(movementDelta({ movementKind: "adjustment", amount: 100, adjustmentSign: 1 })).toBe(100);
    expect(movementDelta({ movementKind: "adjustment", amount: 100, adjustmentSign: -1 })).toBe(-100);
  });

  it("suma lo que está en la cola sin enviar, incluidas las ventas fiadas", () => {
    const pending = pendingDeltas([
      op("credit_movement", { customerId: "c1", movementKind: "payment", amount: 300.1 }),
      op("sale", { paymentMethod: "credit", customerId: "c1", totalAmount: 1000.2 }),
      op("sale", { paymentMethod: "cash", customerId: "c1", totalAmount: 99999 }),
      op("credit_movement", { customerId: "c1", movementKind: "charge", amount: 5000 }, true)
    ]);
    expect(pending.deltas.get("c1")).toBe(700.1);
    expect(withPending([account({ balance: 2000 })], pending)[0]?.balance).toBe(2700.1);
  });

  it("sin conexión suma lo enviado después de bajar la copia, y no lo rechazado", () => {
    const sale = (syncedAt?: string, retryable?: boolean): QueuedOperation => ({
      localId: crypto.randomUUID(), deviceId: "d", kind: "sale", createdAt: "",
      payload: { paymentMethod: "credit", customerId: "c1", totalAmount: 500 },
      ...(syncedAt ? { syncedAt } : {}), ...(retryable === false ? { retryable } : {})
    });
    const copia = "2026-11-30T10:00:00.000Z";
    const pending = pendingDeltas([
      sale("2026-11-30T09:00:00.000Z"), // ya estaba en la copia
      sale("2026-11-30T11:00:00.000Z"), // se envió después: falta en la copia
      sale(undefined, false) // la base la rechazó
    ], copia);
    expect(pending.deltas.get("c1")).toBe(500);
  });

  it("un alta que ya está en la nube no aparece dos veces", () => {
    const alta: QueuedOperation = { localId: "c1", deviceId: "d", kind: "customer", createdAt: "", payload: { name: "Marta Gómez" } };
    expect(withPending([account({})], pendingDeltas([alta]))).toHaveLength(1);
  });
});

describe("tope y buscador (RF-45, RF-47)", () => {
  it("avisa solo si la venta supera el tope definido", () => {
    expect(exceedsLimit(account({ balance: 1500, credit_limit: 2000 }), 500)).toBe(false);
    expect(exceedsLimit(account({ balance: 1500, credit_limit: 2000 }), 500.01)).toBe(true);
    expect(exceedsLimit(account({ balance: 99999, credit_limit: null }), 1)).toBe(false);
  });

  it("busca por nombre sin tildes o por teléfono", () => {
    const list = [account({}), account({ id: "c2", name: "Juan Pérez", phone: null })];
    expect(filterAccounts(list, "gomez").map((a) => a.id)).toEqual(["c1"]);
    expect(filterAccounts(list, "5555").map((a) => a.id)).toEqual(["c1"]);
    expect(filterAccounts(list, "")).toHaveLength(2);
  });
});

describe("movementNote", () => {
  it("muestra el código corto de la venta anulada, como en Reportes", () => {
    expect(movementNote("Anulación de venta 1f195497-dfa3-4db2-8d4f-fd3b317ba55c", true)).toBe("Anulación de venta 1f195497");
  });

  it("sin nota dice de dónde vino el movimiento", () => {
    expect(movementNote(null, true)).toBe("Venta");
    expect(movementNote(null, false)).toBe("—");
  });

  it("una nota escrita a mano queda igual", () => {
    expect(movementNote("Pagó parte en efectivo", false)).toBe("Pagó parte en efectivo");
  });
});
