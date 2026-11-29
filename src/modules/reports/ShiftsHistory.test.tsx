import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { CorrectCountedDialog, shiftDifference, type ShiftRow } from "./ShiftsHistory";

const shift: ShiftRow = {
  id: "t1", status: "closed", opened_at: "2026-11-29T12:00:00Z", closed_at: "2026-11-29T20:00:00Z",
  initial_balance: 2000, final_balance: 11000, counted_cash: 10500,
  registers: { name: "Caja principal" }, profiles: { display_name: "Empleado" }
};

describe("Turnos de caja: diferencia entre lo contado y lo esperado", () => {
  it("dice cuánto falta o sobra", () => {
    expect(shiftDifference(shift)).toEqual({ text: "Faltan $500", tone: "aviso" });
    expect(shiftDifference({ ...shift, counted_cash: 11200 }).text).toBe("Sobran $200");
  });

  it("coincide al centavo, sin avisar por redondeos", () => {
    expect(shiftDifference({ ...shift, counted_cash: 11000.001 })).toEqual({ text: "Coincide", tone: "exito" });
  });

  it("un turno sin contar o abierto no inventa diferencias", () => {
    expect(shiftDifference({ ...shift, counted_cash: null }).text).toBe("Sin contar");
    expect(shiftDifference({ ...shift, status: "open", final_balance: null }).text).toBe("Abierto");
  });
});

describe("Corregir el efectivo contado", () => {
  const html = renderToStaticMarkup(<CorrectCountedDialog shift={shift} onCancel={() => {}} onSaved={() => {}} />);

  it("muestra la caja y el esperado, y trae el contado actual para editar", () => {
    expect(html).toContain("Caja principal");
    expect(html).toContain("$11.000");
    expect(html).toContain('value="10500"');
  });

  it("aclara que el esperado no se toca y que queda en Trazabilidad", () => {
    expect(html).toContain("El esperado no se cambia");
    expect(html).toContain("Trazabilidad");
  });
});
