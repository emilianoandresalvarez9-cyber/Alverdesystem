/**
 * Pedidos de clientes (encargos): lo que un cliente pide y hoy no hay. Sólo administración.
 * Reglas puras de la pantalla: estados, el paso siguiente de cada uno, armado del registro y filtro.
 */
export type OrderStatus = "pendiente" | "avisado" | "entregado" | "cancelado";

export const ORDER_STATUSES: OrderStatus[] = ["pendiente", "avisado", "entregado", "cancelado"];

export const STATUS_LABEL: Record<OrderStatus, string> = {
  pendiente: "Pendiente",
  avisado: "Avisado",
  entregado: "Entregado",
  cancelado: "Cancelado"
};

export type CustomerOrder = {
  id: string;
  customer_name: string;
  phone: string | null;
  requested: string;
  note: string | null;
  status: OrderStatus;
  created_at: string;
  updated_at: string;
};

/** Pendiente → Avisado → Entregado. Entregado y cancelado no avanzan. */
export function nextStatus(status: OrderStatus): OrderStatus | null {
  if (status === "pendiente") return "avisado";
  if (status === "avisado") return "entregado";
  return null;
}

/** Texto del botón que lleva al paso siguiente. */
export function nextStatusAction(status: OrderStatus): string | null {
  const next = nextStatus(status);
  if (next === "avisado") return "Marcar avisado";
  if (next === "entregado") return "Marcar entregado";
  return null;
}

export function isOpen(status: OrderStatus): boolean {
  return status === "pendiente" || status === "avisado";
}

export type OrderDraft = { customerName: string; phone: string; requested: string; note: string };

export type OrderPayload = { customer_name: string; phone: string | null; requested: string; note: string | null };

/** Mismos límites que la base (customer_orders). Devuelve el mensaje de error o el registro listo. */
export function buildOrder(draft: OrderDraft): { error: string } | { payload: OrderPayload } {
  const customer_name = draft.customerName.trim().replace(/\s+/g, " ");
  const requested = draft.requested.trim();
  const phone = draft.phone.trim();
  const note = draft.note.trim();
  if (!customer_name) return { error: "Falta el nombre del cliente." };
  if (customer_name.length > 120) return { error: "El nombre tiene como máximo 120 caracteres." };
  if (!requested) return { error: "Falta qué pide el cliente." };
  if (requested.length > 300) return { error: "Lo que pide tiene como máximo 300 caracteres." };
  if (phone.length > 40) return { error: "El teléfono tiene como máximo 40 caracteres." };
  if (note.length > 500) return { error: "La nota tiene como máximo 500 caracteres." };
  return { payload: { customer_name, phone: phone || null, requested, note: note || null } };
}

export type OrderFilter = "abiertos" | "todos";

const normalize = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** Abiertos (pendientes y avisados) o todos; la búsqueda mira cliente, teléfono, lo pedido y la nota. */
export function filterOrders(orders: CustomerOrder[], filter: OrderFilter, search: string): CustomerOrder[] {
  const term = normalize(search.trim());
  return orders.filter((order) => {
    if (filter === "abiertos" && !isOpen(order.status)) return false;
    if (!term) return true;
    return [order.customer_name, order.phone ?? "", order.requested, order.note ?? ""].some((field) => normalize(field).includes(term));
  });
}
