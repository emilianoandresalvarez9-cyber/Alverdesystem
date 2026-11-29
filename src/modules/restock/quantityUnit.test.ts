import { describe, expect, it } from "vitest";
import { restockQuantityUnit } from "./quantityUnit";

describe("E-08: Ingreso rápido dice en qué unidad va la cantidad", () => {
  it("Balanza por peso: en gramos y sin proponer 1 (sería un gramo)", () => {
    const unit = restockQuantityUnit({ presentation_name: "Balanza", base_unit: "gram", sold_by_weight: true });
    expect(unit.suffix).toBe("g");
    expect(unit.help).toMatch(/gramos/);
    expect(unit.initial).toBe("");
  });

  it("Balanza por volumen: en mililitros", () => {
    expect(restockQuantityUnit({ presentation_name: "Suelto", base_unit: "millilitre", sold_by_weight: true }).suffix).toBe("ml");
  });

  it("Presentación envasada: unidades de esa presentación, propone 1", () => {
    const unit = restockQuantityUnit({ presentation_name: "Bolsa 500 g", base_unit: "gram", sold_by_weight: false });
    expect(unit.suffix).toBe("u.");
    expect(unit.help).toContain("«Bolsa 500 g»");
    expect(unit.initial).toBe("1");
  });
});
