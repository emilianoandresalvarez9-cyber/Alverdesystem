import { describe, expect, it } from "vitest";
import {
  EMPTY_FISCAL_FORM, cleanCuit, fiscalFormFrom, fiscalFormProblem, fiscalRow, invoiceStatusView, isValidCuit, voucherLabel
} from "./invoicingRules";

describe("Facturación: CUIT", () => {
  it("acepta guiones y espacios, y guarda sólo los números", () => {
    expect(cleanCuit("20-12345678-6")).toBe("20123456786");
    expect(cleanCuit(" 30 71234567 1 ")).toBe("30712345671");
  });

  it("controla el dígito verificador", () => {
    expect(isValidCuit("20-12345678-6")).toBe(true);
    expect(isValidCuit("20-12345678-5")).toBe(false);
    expect(isValidCuit("2012345678")).toBe(false);
    expect(isValidCuit("30-71234567-1")).toBe(true);
  });
});

describe("Facturación: configuración por sucursal", () => {
  const form = { ...EMPTY_FISCAL_FORM, cuit: "20-12345678-6", pointOfSale: "3" };

  it("sin activar se puede guardar incompleta, para ir cargando los datos", () => {
    expect(fiscalFormProblem(EMPTY_FISCAL_FORM)).toBeNull();
    expect(fiscalFormProblem({ ...EMPTY_FISCAL_FORM, cuit: "20-12345678-6" })).toBeNull();
  });

  it("para activar hacen falta CUIT válido y punto de venta", () => {
    expect(fiscalFormProblem({ ...form, enabled: true })).toBeNull();
    expect(fiscalFormProblem({ ...form, enabled: true, pointOfSale: "" })).toMatch(/punto de venta/);
    expect(fiscalFormProblem({ ...form, enabled: true, cuit: "" })).toMatch(/CUIT/);
    expect(fiscalFormProblem({ ...form, cuit: "20-12345678-5" })).toMatch(/no es válido/);
    expect(fiscalFormProblem({ ...form, pointOfSale: "0" })).toMatch(/de 1 a 99998/);
    expect(fiscalFormProblem({ ...form, pointOfSale: "3a" })).toMatch(/es un número/);
  });

  it("la fila que se guarda va sin guiones y con número", () => {
    expect(fiscalRow("suc", { ...form, enabled: true })).toEqual({
      branch_id: "suc", enabled: true, cuit: "20123456786", tax_condition: "monotributo", point_of_sale: 3, environment: "homologacion"
    });
    expect(fiscalRow("suc", EMPTY_FISCAL_FORM)).toMatchObject({ cuit: null, point_of_sale: null });
  });

  it("lo guardado vuelve al formulario igual", () => {
    const row = fiscalRow("suc", { ...form, taxCondition: "responsable_inscripto", environment: "produccion" });
    expect(fiscalFormFrom(row)).toEqual({ ...form, cuit: "20123456786", taxCondition: "responsable_inscripto", environment: "produccion" });
    expect(fiscalFormFrom(null)).toEqual(EMPTY_FISCAL_FORM);
  });
});

describe("Facturación: cómo se muestra cada factura", () => {
  it("número de comprobante con punto de venta y número completos", () => {
    expect(voucherLabel(11, 3, 12)).toBe("Factura C 00003-00000012");
    expect(voucherLabel(6, 1, null)).toBe("Factura B (sin número)");
  });

  it("estado en palabras, no sólo por color", () => {
    expect(invoiceStatusView("authorized")).toEqual({ text: "Facturada", tone: "exito" });
    expect(invoiceStatusView("pending").text).toBe("Pendiente");
    expect(invoiceStatusView("rejected").tone).toBe("error");
    expect(invoiceStatusView("cancelled").text).toBe("Cancelada");
  });
});
