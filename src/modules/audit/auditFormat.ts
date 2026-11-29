/**
 * RF-60: cómo se muestra cada cambio del historial. El trigger guarda los valores como
 * JSON (los numéricos llegan como texto, "9500.00"); acá se vuelven legibles.
 */
import type { Json } from "../../shared/supabase/database.types";
import { formatMoney } from "../pos/money";
import { formatDayTime } from "../../shared/format/date";

export const ENTITY_LABELS: Record<string, string> = {
  products: "Producto",
  product_presentations: "Presentación",
  brands: "Marca",
  categories: "Rubro",
  labels: "Etiqueta",
  customers: "Cliente",
  sales: "Venta",
  cash_shifts: "Turno de caja",
  profiles: "Usuario",
  fiscal_settings: "Datos fiscales"
};

export const FIELD_LABELS: Record<string, string> = {
  name: "Nombre",
  sale_price: "Precio de venta",
  active: "Activo",
  archived_at: "Archivado",
  brand_id: "Marca",
  category_id: "Rubro",
  parent_id: "Rubro padre",
  base_quantity: "Cantidad base",
  base_unit: "Unidad base",
  internal_barcode: "Código interno",
  manufacturer_barcode: "Código del fabricante",
  price_multiplier: "Multiplicador",
  open_shelf_life_days: "Vida útil abierto (días)",
  label_text: "Texto de etiqueta",
  phone: "Teléfono",
  credit_limit: "Tope de fiado",
  status: "Estado",
  total_amount: "Total",
  payment_method: "Medio de pago",
  initial_balance: "Monto inicial",
  final_balance: "Efectivo esperado",
  counted_cash: "Efectivo contado",
  cuit: "CUIT",
  tax_condition: "Condición fiscal",
  point_of_sale: "Punto de venta",
  environment: "Entorno de ARCA",
  enabled: "Factura",
  opened_at: "Apertura",
  closed_at: "Cierre",
  register_id: "Caja",
  user_id: "Cajera o cajero",
  role: "Rol",
  branch_id: "Sucursal"
};

/** Estados de venta y de turno tal como los guarda la base; concuerdan con «Estado». */
const STATUS_LABELS: Record<string, string> = { open: "Abierto", closed: "Cerrado", voided: "Anulado" };

const MONEY_FIELDS = new Set(["sale_price", "credit_limit", "total_amount", "initial_balance", "final_balance", "counted_cash"]);
const DATE_FIELDS = new Set(["archived_at", "opened_at", "closed_at"]);
const ROLE_LABELS: Record<string, string> = { administrator: "Administración", employee: "Empleado" };

export function entityLabel(entity: string): string {
  return ENTITY_LABELS[entity] ?? entity;
}

export function fieldLabel(field: string): string {
  return FIELD_LABELS[field] ?? field;
}

/** Valor legible: dinero con formato, booleanos en castellano, vacío como "—". */
/**
 * `names`: nombres conocidos por id (por ejemplo, las sucursales), para los campos que guardan un id.
 * Si el id no está, se muestra tal cual.
 */
export function formatValue(field: string, value: Json | null | undefined, names: Readonly<Record<string, string>> = {}): string {
  if (value === null || value === undefined) return "—";
  if (field === "branch_id" && typeof value === "string") return names[value] ?? value;
  if (typeof value === "boolean") return value ? "Sí" : "No";
  // El trigger guarda cada valor como texto: un sí/no llega como "true"/"false".
  if (value === "true" || value === "false") return value === "true" ? "Sí" : "No";
  if (field === "role" && typeof value === "string") return ROLE_LABELS[value] ?? value;
  if (field === "status" && typeof value === "string") return STATUS_LABELS[value] ?? value;
  if (MONEY_FIELDS.has(field)) {
    const n = Number(value);
    if (Number.isFinite(n)) return formatMoney(n);
  }
  if (DATE_FIELDS.has(field) && typeof value === "string") return formatDayTime(value);
  if (typeof value === "string" || typeof value === "number") return String(value);
  return JSON.stringify(value);
}

export interface AuditFilters {
  text: string;
  entity: string;
  userId: string;
  from: string; // yyyy-mm-dd
  to: string;   // yyyy-mm-dd (inclusive)
}

export const EMPTY_FILTERS: AuditFilters = { text: "", entity: "", userId: "", from: "", to: "" };

/** Argumentos de la RPC: fechas locales → rango [desde 00:00, hasta+1 00:00). */
export function toSearchArgs(filters: AuditFilters, limit = 200): {
  p_text?: string; p_entity?: string; p_user_id?: string; p_from?: string; p_to?: string; p_limit: number;
} {
  const args: ReturnType<typeof toSearchArgs> = { p_limit: limit };
  if (filters.text.trim()) args.p_text = filters.text.trim();
  if (filters.entity) args.p_entity = filters.entity;
  if (filters.userId) args.p_user_id = filters.userId;
  if (filters.from) args.p_from = new Date(`${filters.from}T00:00:00`).toISOString();
  if (filters.to) {
    const end = new Date(`${filters.to}T00:00:00`);
    end.setDate(end.getDate() + 1);
    args.p_to = end.toISOString();
  }
  return args;
}
