import { describe, expect, it } from "vitest";
import { buildOrder, filterOrders, isOpen, nextStatus, nextStatusAction, type CustomerOrder } from "./customerOrders";

const order = (over: Partial<CustomerOrder>): CustomerOrder => ({
  id: "1", customer_name: "Betty Cantizano", phone: null, requested: "Tierra abonada", note: null,
  status: "pendiente", created_at: "2026-12-16T17:51:38Z", updated_at: "2026-12-16T17:51:38Z", ...over
});

describe("Pedidos de clientes", () => {
  it("avanza pendiente → avisado → entregado y ahí se detiene", () => {
    expect(nextStatus("pendiente")).toBe("avisado");
    expect(nextStatus("avisado")).toBe("entregado");
    expect(nextStatus("entregado")).toBeNull();
    expect(nextStatus("cancelado")).toBeNull();
    expect(nextStatusAction("pendiente")).toBe("Marcar avisado");
    expect(nextStatusAction("entregado")).toBeNull();
  });

  it("sólo pendientes y avisados cuentan como abiertos", () => {
    expect(isOpen("pendiente")).toBe(true);
    expect(isOpen("avisado")).toBe(true);
    expect(isOpen("entregado")).toBe(false);
    expect(isOpen("cancelado")).toBe(false);
  });

  it("pide nombre y lo que se pide, y limpia espacios y vacíos", () => {
    expect(buildOrder({ customerName: " ", phone: "", requested: "Algo", note: "" })).toEqual({ error: "Falta el nombre del cliente." });
    expect(buildOrder({ customerName: "Ana", phone: "", requested: "  ", note: "" })).toEqual({ error: "Falta qué pide el cliente." });
    expect(buildOrder({ customerName: "  Betty   Cantizano ", phone: " ", requested: " Tierra abonada ", note: "" }))
      .toEqual({ payload: { customer_name: "Betty Cantizano", phone: null, requested: "Tierra abonada", note: null } });
    expect("error" in buildOrder({ customerName: "x".repeat(121), phone: "", requested: "a", note: "" })).toBe(true);
  });

  it("filtra abiertos y busca sin importar tildes ni mayúsculas", () => {
    const list = [order({ id: "1" }), order({ id: "2", status: "entregado", customer_name: "José Pérez", requested: "Harina" })];
    expect(filterOrders(list, "abiertos", "").map((o) => o.id)).toEqual(["1"]);
    expect(filterOrders(list, "todos", "").map((o) => o.id)).toEqual(["1", "2"]);
    expect(filterOrders(list, "todos", "jose").map((o) => o.id)).toEqual(["2"]);
    expect(filterOrders(list, "todos", "TIERRA").map((o) => o.id)).toEqual(["1"]);
  });
});
