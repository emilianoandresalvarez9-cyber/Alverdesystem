import { describe, expect, it } from "vitest";
import { directionTo, stepIndex } from "./ProductShowcase";

describe("stepIndex", () => {
  it("avanza y vuelve de a uno", () => {
    expect(stepIndex(0, 1, 6)).toBe(1);
    expect(stepIndex(3, -1, 6)).toBe(2);
  });

  it("da la vuelta en los extremos", () => {
    expect(stepIndex(5, 1, 6)).toBe(0);
    expect(stepIndex(0, -1, 6)).toBe(5);
  });
});

describe("directionTo", () => {
  it("una miniatura de más adelante entra por la derecha y una de atrás por la izquierda", () => {
    expect(directionTo(1, 4)).toBe(1);
    expect(directionTo(4, 1)).toBe(-1);
  });
});
