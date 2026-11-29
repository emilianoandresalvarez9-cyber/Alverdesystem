// Facturación electrónica ARCA (etapa 1): reglas puras de la pantalla de Administración.

export type TaxCondition = "monotributo" | "responsable_inscripto";
export type FiscalEnvironment = "homologacion" | "produccion";
export type InvoiceStatus = "pending" | "authorized" | "rejected" | "cancelled";

export type FiscalForm = {
  enabled: boolean;
  cuit: string;
  taxCondition: TaxCondition;
  pointOfSale: string;
  environment: FiscalEnvironment;
};

export const EMPTY_FISCAL_FORM: FiscalForm = {
  enabled: false, cuit: "", taxCondition: "monotributo", pointOfSale: "", environment: "homologacion"
};

/** «20-12345678-6» o «20 12345678 6» → «20123456786». */
export function cleanCuit(text: string): string {
  return text.replace(/[\s.-]/g, "");
}

/** CUIT de 11 números con el dígito verificador correcto (módulo 11). */
export function isValidCuit(text: string): boolean {
  const cuit = cleanCuit(text);
  if (!/^\d{11}$/.test(cuit)) return false;
  const weights = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const sum = weights.reduce((total, weight, i) => total + weight * Number(cuit[i]), 0);
  const rest = 11 - (sum % 11);
  const check = rest === 11 ? 0 : rest === 10 ? 9 : rest;
  return check === Number(cuit[10]);
}

/** Lo que impide guardar, o null. Para guardar sin activar alcanza con un CUIT bien escrito o vacío. */
export function fiscalFormProblem(form: FiscalForm): string | null {
  const cuit = cleanCuit(form.cuit);
  if (cuit !== "" && !isValidCuit(cuit)) return "El CUIT no es válido: revisá los 11 números.";
  const pos = form.pointOfSale.trim();
  if (pos !== "" && !/^\d{1,5}$/.test(pos)) return "El punto de venta es un número, por ejemplo 3.";
  if (pos !== "" && (Number(pos) < 1 || Number(pos) > 99998)) return "El punto de venta va de 1 a 99998.";
  if (form.enabled && cuit === "") return "Para facturar hace falta el CUIT.";
  if (form.enabled && pos === "") return "Para facturar hace falta el punto de venta de web services.";
  return null;
}

/** La fila para guardar en fiscal_settings. */
export function fiscalRow(branchId: string, form: FiscalForm) {
  const pos = form.pointOfSale.trim();
  return {
    branch_id: branchId,
    enabled: form.enabled,
    cuit: cleanCuit(form.cuit) || null,
    tax_condition: form.taxCondition,
    point_of_sale: pos === "" ? null : Number(pos),
    environment: form.environment
  };
}

export function fiscalFormFrom(row: {
  enabled: boolean; cuit: string | null; tax_condition: string; point_of_sale: number | null; environment: string;
} | null): FiscalForm {
  if (!row) return EMPTY_FISCAL_FORM;
  return {
    enabled: row.enabled,
    cuit: row.cuit ?? "",
    taxCondition: row.tax_condition === "responsable_inscripto" ? "responsable_inscripto" : "monotributo",
    pointOfSale: row.point_of_sale == null ? "" : String(row.point_of_sale),
    environment: row.environment === "produccion" ? "produccion" : "homologacion"
  };
}

const VOUCHER_NAMES: Record<number, string> = { 6: "Factura B", 11: "Factura C" };

/** «Factura C 00003-00000012»; sin número todavía, «Factura C (sin número)». */
export function voucherLabel(type: number, pointOfSale: number, number: number | null): string {
  const name = VOUCHER_NAMES[type] ?? `Comprobante ${type}`;
  if (number == null) return `${name} (sin número)`;
  return `${name} ${String(pointOfSale).padStart(5, "0")}-${String(number).padStart(8, "0")}`;
}

export function invoiceStatusView(status: string): { text: string; tone: "neutro" | "exito" | "aviso" | "error" } {
  switch (status) {
    case "authorized": return { text: "Facturada", tone: "exito" };
    case "pending": return { text: "Pendiente", tone: "aviso" };
    case "rejected": return { text: "Rechazada", tone: "error" };
    case "cancelled": return { text: "Cancelada", tone: "neutro" };
    default: return { text: status, tone: "neutro" };
  }
}
