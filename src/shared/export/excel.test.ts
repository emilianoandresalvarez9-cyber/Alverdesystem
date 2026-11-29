import { describe, expect, it } from "vitest";
import { excelCell } from "./excel";

describe("celdas del Excel en español", () => {
  it("importes con coma decimal, también si llegan como texto", () => {
    expect(excelCell(1900.5)).toBe("1900,5");
    expect(excelCell("3200.00")).toBe("3200,00");
    expect(excelCell("-15.50")).toBe("-15,50");
    expect(excelCell(12)).toBe("12");
  });

  it("los códigos de barras quedan como texto y no en notación científica", () => {
    expect(excelCell("7790000000007")).toBe('="7790000000007"');
    expect(excelCell("123")).toBe("123");
  });

  it("un texto que parece fórmula no se ejecuta", () => {
    expect(excelCell("=HYPERLINK(\"x\")")).toBe("'=HYPERLINK(\"x\")");
    expect(excelCell("+54 11 1234")).toBe("'+54 11 1234");
  });

  it("textos comunes y vacíos quedan igual", () => {
    expect(excelCell("Almendra E2E")).toBe("Almendra E2E");
    expect(excelCell(null)).toBe("");
    expect(excelCell(undefined)).toBe("");
    expect(excelCell(true)).toBe("true");
  });
});
