import { describe, expect, it } from "vitest";
import { lotActions } from "./StockLotsTable";
import { isActiveLot } from "./useStockLots";
import type { StockLot } from "./types";

const lot = (patch: Partial<StockLot>): StockLot => ({
  id: "l1", presentation_id: "p1", supplier_id: null, initial_quantity: 1000, current_quantity: 1000, received_at: "2026-11-01",
  manufacturer_expiry_date: null, opened_at: null, portioned_at: null, status: "open", created_at: "2026-11-01",
  product_id: "x", product_name: "Almendra", presentation_name: "Granel", base_unit: "gram", base_quantity: 1, sold_by_weight: true,
  open_shelf_life_days: 30, supplier_name: null, branch_id: "b", branch_name: "Centro",
  effective_expiry_date: null, expiry_status: "good", days_until_expiry: null, ...patch
});
const noop = () => undefined;
const keys = (l: StockLot) => lotActions(l, { hasActiveBag: false, canFraction: true, canTransfer: true,
  onOpen: noop, onFraction: noop, onAdjust: noop, onTransfer: noop }).all.map((a) => a.key);

describe("acciones de un lote", () => {
  it("una bolsa de granel cerrada se puede abrir", () => {
    expect(keys(lot({}))).toContain("open");
  });

  it("un lote de frascos no ofrece «Abrir bolsa»", () => {
    expect(keys(lot({ sold_by_weight: false, presentation_name: "Frasco 500 g", base_quantity: 500 }))).not.toContain("open");
  });

  it("un lote agotado sólo se ajusta: no se abre, no se fracciona ni se traspasa", () => {
    expect(keys(lot({ current_quantity: 0 }))).toEqual(["adjust"]);
    expect(keys(lot({ current_quantity: 0, opened_at: "2026-11-02" }))).toEqual(["adjust"]);
  });
});

describe("lotes activos (KPIs y «Solo abiertos»)", () => {
  it("agotado no cuenta como abierto; con faltante sí, para poder ajustarlo", () => {
    expect(isActiveLot({ status: "open", current_quantity: 10 })).toBe(true);
    expect(isActiveLot({ status: "open", current_quantity: 0 })).toBe(false);
    expect(isActiveLot({ status: "open", current_quantity: -3 })).toBe(true);
    expect(isActiveLot({ status: "closed", current_quantity: 5 })).toBe(false);
  });
});
