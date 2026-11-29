import { describe, expect, it } from "vitest";
import { expiredByPresentation, expiredNotice, localToday, type LotExpiryRow } from "./expiredStock";
import type { CartLine, PosEntry } from "./types";

const lot = (over: Partial<LotExpiryRow>): LotExpiryRow => ({
  presentation_id: "p1", branch_id: "b1", current_quantity: 5, effective_expiry_date: "2026-11-07", ...over
});

const entry = (presentationId: string, productName: string): PosEntry => ({
  presentationId, productId: `prod-${presentationId}`, productName, presentationName: "Unidad",
  baseUnit: "unit", baseQuantity: 1, salePrice: 1000, soldByWeight: false, internalBarcode: null, manufacturerBarcode: null
});
const line = (presentationId: string, productName: string): CartLine => ({
  lineId: `l-${presentationId}-${productName}`, entry: entry(presentationId, productName), quantity: 1
});

describe("expiredByPresentation", () => {
  it("marca la presentación con stock en un lote vencido", () => {
    expect(expiredByPresentation([lot({})], "b1", "2026-11-29").get("p1")).toBe("2026-11-07");
  });

  it("no cuenta el lote que vence hoy, el que no tiene fecha ni el que quedó en cero", () => {
    const rows = [
      lot({ effective_expiry_date: "2026-11-29" }),
      lot({ presentation_id: "p2", effective_expiry_date: null }),
      lot({ presentation_id: "p3", current_quantity: 0 })
    ];
    expect(expiredByPresentation(rows, "b1", "2026-11-29").size).toBe(0);
  });

  it("ignora los lotes de otra sucursal", () => {
    expect(expiredByPresentation([lot({ branch_id: "b2" })], "b1", "2026-11-29").size).toBe(0);
  });

  it("se queda con el vencimiento más viejo", () => {
    const rows = [lot({ effective_expiry_date: "2026-11-20" }), lot({ effective_expiry_date: "2026-10-01" })];
    expect(expiredByPresentation(rows, "b1", "2026-11-29").get("p1")).toBe("2026-10-01");
  });
});

describe("expiredNotice", () => {
  const expired = new Map([["p1", "2026-11-07"]]);

  it("no avisa si nada del ticket está vencido", () => {
    expect(expiredNotice([line("p2", "Yerba")], expired)).toBeNull();
  });

  it("nombra el producto y la fecha una sola vez aunque esté en dos líneas", () => {
    const text = expiredNotice([line("p1", "Ketchup"), line("p1", "Ketchup"), line("p2", "Yerba")], expired);
    expect(text).toBe("Hay stock vencido de Ketchup (venció el 07/11/2026). Mirá la fecha del envase antes de entregarlo.");
  });
});

describe("localToday", () => {
  it("usa la fecha local, no la UTC", () => {
    expect(localToday(new Date(2026, 10, 9, 23, 30))).toBe("2026-11-09");
  });
});
