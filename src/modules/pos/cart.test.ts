import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildSalePayload, cartReducer, cartTotal } from "./cart";
import type { CartLine, PosEntry } from "./types";

const unit: PosEntry = {
  presentationId: "bolsa", productId: "n", productName: "Nueces", presentationName: "250 g",
  baseUnit: "gram", baseQuantity: 250, salePrice: 1500, soldByWeight: false, internalBarcode: "1", manufacturerBarcode: null
};
// ADR-001: una presentación "Balanza" es por gramo; $3000/kg se guarda como $3 por gramo.
const bulk: PosEntry = {
  ...unit, presentationId: "lentejas-granel", presentationName: "granel", baseQuantity: 1, salePrice: 3, soldByWeight: true
};

let n = 0;
const id = () => `id-${++n}`;

describe("carrito", () => {
  it("agrupa productos por unidad en una línea", () => {
    let lines: CartLine[] = [];
    lines = cartReducer(lines, { type: "add", entry: unit, lineId: id() });
    lines = cartReducer(lines, { type: "add", entry: unit, lineId: id() });
    expect(lines).toHaveLength(1);
    expect(lines[0]?.quantity).toBe(2);
    expect(cartTotal(lines)).toBe(3000);
  });

  it("RF-33: 350 g de un granel a $3000/kg suman $1050", () => {
    const lines = cartReducer([], { type: "addWeighed", entry: bulk, weight: 350, lineId: id() });
    expect(lines[0]?.quantity).toBe(350);
    expect(cartTotal(lines)).toBe(1050);
  });

  it("un producto por peso no se agrega sin peso", () => {
    expect(cartReducer([], { type: "add", entry: bulk, lineId: id() })).toEqual([]);
    expect(cartReducer([], { type: "addWeighed", entry: bulk, weight: 0, lineId: id() })).toEqual([]);
  });

  it("cantidad 0 quita la línea", () => {
    const lines = cartReducer([], { type: "add", entry: unit, lineId: "x" });
    expect(cartReducer(lines, { type: "setQuantity", lineId: "x", quantity: 0 })).toEqual([]);
  });
});

describe("buildSalePayload (contrato con process_offline_sale)", () => {
  const lines: CartLine[] = [
    { lineId: "a", entry: unit, quantity: 3 },
    { lineId: "b", entry: bulk, quantity: 350, weight: 350 }
  ];

  it("envía cantidades en unidades de presentación y el total que se mostró", () => {
    const payload = buildSalePayload(lines, { shiftId: "turno", paymentMethod: "qr", newId: id });
    expect(payload.totalAmount).toBe(5550);
    expect(payload.items.map((i) => [i.presentationId, i.quantity, i.unitPrice])).toEqual([
      ["bolsa", 3, 1500],
      ["lentejas-granel", 350, 3]
    ]);
    expect(payload).not.toHaveProperty("customerId");
  });

  it("un fiado sin cliente no se arma", () => {
    expect(() => buildSalePayload(lines, { shiftId: "turno", paymentMethod: "credit", newId: id })).toThrow(/cliente/);
  });

  it("una venta vacía no se arma", () => {
    expect(() => buildSalePayload([], { shiftId: "turno", paymentMethod: "cash", newId: id })).toThrow();
  });
});

describe("cartReducer «sold» (A-06): después de cobrar sale sólo lo cobrado", () => {
  const charged: CartLine[] = [
    { lineId: "a", entry: unit, quantity: 2 },
    { lineId: "b", entry: bulk, quantity: 350, weight: 350 }
  ];

  it("si nada cambió durante el guardado, el carrito queda vacío", () => {
    expect(cartReducer(charged, { type: "sold", lines: charged })).toEqual([]);
  });

  it("un producto escaneado mientras se guardaba la venta sigue en el carrito", () => {
    const other: PosEntry = { ...unit, presentationId: "otra", productName: "Almendras" };
    const during = cartReducer(charged, { type: "add", entry: other, lineId: "c" });
    expect(cartReducer(during, { type: "sold", lines: charged })).toEqual([{ lineId: "c", entry: other, quantity: 1 }]);
  });

  it("si se escaneó otra unidad del mismo producto, queda esa unidad de más", () => {
    const during = cartReducer(charged, { type: "add", entry: unit, lineId: "x" });
    expect(during.find((l) => l.lineId === "a")?.quantity).toBe(3);
    expect(cartReducer(during, { type: "sold", lines: charged })).toEqual([{ lineId: "a", entry: unit, quantity: 1 }]);
  });

  it("una pesada nueva queda; la pesada cobrada sale entera", () => {
    const during = cartReducer(charged, { type: "addWeighed", entry: bulk, weight: 120, lineId: "p2" });
    expect(cartReducer(during, { type: "sold", lines: charged }).map((l) => l.lineId)).toEqual(["p2"]);
  });

  it("la caja usa «sold» con el carrito cobrado y no vacía todo", () => {
    const source = readFileSync(join(process.cwd(), "src/modules/pos/PosPage.tsx"), "utf8");
    const afterSave = source.slice(source.indexOf('await enqueueOperation({ kind: "sale", payload });'));
    expect(afterSave.slice(0, 220)).toContain('dispatch({ type: "sold", lines });');
  });
});

