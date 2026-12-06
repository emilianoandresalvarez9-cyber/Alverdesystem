import { describe, expect, it } from "vitest";
import { parseAmount } from "./amount";

describe("importes escritos a mano", () => {
  it("el punto con tres cifras es de miles", () => {
    expect(parseAmount("1.500")).toBe(1500);
    expect(parseAmount("50.000")).toBe(50000);
    expect(parseAmount("1.234.567,89")).toBe(1234567.89);
    expect(parseAmount("$ 1.500,50")).toBe(1500.5);
  });

  it("con una o dos cifras después, punto o coma son decimales", () => {
    expect(parseAmount("1500,5")).toBe(1500.5);
    expect(parseAmount("3150.00")).toBe(3150);
    expect(parseAmount("12.5")).toBe(12.5);
    expect(parseAmount("0")).toBe(0);
  });

  it("lo que no es un número claro se rechaza", () => {
    for (const text of ["", "abc", "1,500,00", "-50", "1e3", "1.50.0", "Infinity", "12.345,678"]) expect(parseAmount(text)).toBeNull();
  });
});
