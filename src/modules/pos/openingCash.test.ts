import { describe, expect, it } from "vitest";
import { parseOpeningCash } from "./openingCash";

describe("parseOpeningCash", () => {
  it("toma el campo vacío como caja en cero", () => {
    expect(parseOpeningCash("")).toBe(0);
    expect(parseOpeningCash("   ")).toBe(0);
  });

  it("lee pesos enteros y con centavos, con coma o punto", () => {
    expect(parseOpeningCash("10000")).toBe(10000);
    expect(parseOpeningCash("1500,50")).toBe(1500.5);
    expect(parseOpeningCash("1500.5")).toBe(1500.5);
  });

  it("rechaza negativos, texto y más de dos decimales", () => {
    expect(parseOpeningCash("-5")).toBeNull();
    expect(parseOpeningCash("diez")).toBeNull();
    expect(parseOpeningCash("10.000")).toBeNull();
    expect(parseOpeningCash("1e5")).toBeNull();
  });
});
