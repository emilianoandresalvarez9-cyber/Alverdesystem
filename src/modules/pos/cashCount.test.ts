import { describe, expect, it } from "vitest";
import { cashDifference, parseCountedCash } from "./cashCount";

describe("parseCountedCash", () => {
  it("vacío es que no se contó", () => {
    expect(parseCountedCash("")).toBeNull();
    expect(parseCountedCash("  ")).toBeNull();
  });

  it("lee pesos con coma o punto decimal", () => {
    expect(parseCountedCash("10500")).toBe(10500);
    expect(parseCountedCash("10500,50")).toBe(10500.5);
  });

  it("un importe mal escrito no se guarda", () => {
    expect(parseCountedCash("10.500")).toBeUndefined();
    expect(parseCountedCash("-200")).toBeUndefined();
  });
});

describe("cashDifference", () => {
  it("coincide aunque haya diferencia de fracciones de centavo", () => {
    expect(cashDifference(10000, 10000.001)).toEqual({ kind: "coincide", amount: 0 });
  });

  it("dice si sobra o falta, y cuánto", () => {
    expect(cashDifference(10000, 10250)).toEqual({ kind: "sobra", amount: 250 });
    expect(cashDifference(10000, 9800.5)).toEqual({ kind: "falta", amount: 199.5 });
  });
});
