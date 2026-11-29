import { describe, expect, it } from "vitest";
import { selectFilledValue } from "./TextField";

const input = (value: string) => {
  const state = { value, selected: 0, select() { state.selected += 1; } };
  return state;
};

describe("selectFilledValue", () => {
  it("selecciona el valor que ya trae el campo para que lo tipeado lo reemplace", () => {
    const field = input("1");
    expect(selectFilledValue(field)).toBe(true);
    expect(field.selected).toBe(1);
  });

  it("no hace nada en un campo vacío", () => {
    const field = input("");
    expect(selectFilledValue(field)).toBe(false);
    expect(field.selected).toBe(0);
  });
});
