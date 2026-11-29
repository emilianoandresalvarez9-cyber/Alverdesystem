import { describe, expect, it } from "vitest";
import { cardPrice } from "./cardPrice";

const pres = (sale_price: number, sold_by_weight = false, extra: { active?: boolean; branch_prices?: Record<string, number> } = {}) =>
  ({ sale_price, sold_by_weight, active: extra.active ?? true, branch_prices: extra.branch_prices ?? null });

describe("cardPrice", () => {
  it("con envases muestra el más barato, aunque también se venda a granel", () => {
    expect(cardPrice([pres(5300), pres(2900), pres(18.5, true)], null)).toEqual({ kind: "unit", value: 2900 });
  });

  it("si sólo se vende a granel muestra el precio por kilo", () => {
    expect(cardPrice([pres(18.5, true)], null)).toEqual({ kind: "kilo", value: 18500 });
  });

  it("ignora presentaciones archivadas y sin precio", () => {
    expect(cardPrice([pres(900, false, { active: false }), pres(0), pres(4.2, true)], null)).toEqual({ kind: "kilo", value: 4200 });
    expect(cardPrice([pres(0)], null)).toBeNull();
  });

  it("usa el precio propio de la sucursal", () => {
    expect(cardPrice([pres(3000, false, { branch_prices: { b1: 3400 } })], "b1")).toEqual({ kind: "unit", value: 3400 });
  });
});
