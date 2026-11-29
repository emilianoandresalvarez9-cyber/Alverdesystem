import { describe, expect, it } from "vitest";
import { stockWarningText } from "./warningText";

describe("stockWarningText", () => {
  it("una unidad no se lee como mil", () => {
    expect(stockWarningText("Stock negativo: faltaron 1.000 unidades de la presentación.")).toBe("Stock negativo: faltó 1 unidad de la presentación.");
  });

  it("varias unidades y fracciones van sin ceros de relleno", () => {
    expect(stockWarningText("Stock negativo: faltaron 3.000 unidades de la presentación.")).toBe("Stock negativo: faltaron 3 unidades de la presentación.");
    expect(stockWarningText("Stock negativo: faltaron 0.500 unidades de la presentación.")).toBe("Stock negativo: faltaron 0,5 unidades de la presentación.");
  });

  it("deja igual un aviso con otro texto", () => {
    expect(stockWarningText("Venta registrada sin lotes cargados.")).toBe("Venta registrada sin lotes cargados.");
  });
});
