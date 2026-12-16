import { getSupabase } from "../../shared/supabase/client";
import type { CustomerOrder, OrderPayload, OrderStatus } from "./customerOrders";

/** La tabla es sólo de administración (RLS): un empleado recibe una lista vacía. */
export async function loadOrders(): Promise<CustomerOrder[]> {
  const { data, error } = await getSupabase().from("customer_orders")
    .select("id, customer_name, phone, requested, note, status, created_at, updated_at")
    .order("created_at", { ascending: false }).order("id");
  if (error) throw new Error(`No se pudieron cargar los pedidos: ${error.message}`);
  return (data ?? []) as CustomerOrder[];
}

export async function createOrder(payload: OrderPayload): Promise<void> {
  const { error } = await getSupabase().from("customer_orders").insert(payload);
  if (error) throw new Error(`No se pudo guardar el pedido: ${error.message}`);
}

export async function updateOrder(id: string, changes: Partial<OrderPayload> & { status?: OrderStatus }): Promise<void> {
  const { error } = await getSupabase().from("customer_orders").update(changes).eq("id", id);
  if (error) throw new Error(`No se pudo actualizar el pedido: ${error.message}`);
}
