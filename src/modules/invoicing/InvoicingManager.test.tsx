// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => {
  const state = {
    settings: null as Record<string, unknown> | null,
    upserts: [] as Record<string, unknown>[],
    invoices: [] as Record<string, unknown>[],
    rpcs: [] as unknown[],
    invoked: [] as string[],
    invokeError: null as { message: string } | null
  };
  const builder = (table: string) => {
    const b = {
      select: () => b, eq: () => b, order: () => b, limit: () => b,
      maybeSingle: async () => ({ data: state.settings, error: null }),
      upsert: async (row: Record<string, unknown>) => { state.upserts.push(row); return { error: null }; },
      then: <T,>(resolve: (v: unknown) => T) => Promise.resolve({ data: table === "invoices" ? state.invoices : [], error: null }).then(resolve)
    };
    return b;
  };
  return { state, client: {
    from: builder,
    rpc: async (...args: unknown[]) => { state.rpcs.push(args); return { error: null }; },
    functions: { invoke: async (name: string) => {
      state.invoked.push(name);
      return state.invokeError ? { data: null, error: state.invokeError } : { data: { authorized: 1, rejected: 0, retried: 0 }, error: null };
    } }
  } };
});

vi.mock("../../shared/supabase/client", () => ({ getSupabase: () => db.client, SQL_NULL: null }));
vi.mock("../../shared/branch/BranchContext", () => ({
  useBranch: () => ({ branches: [{ id: "suc-1", name: "Centro" }], workingBranchId: "suc-1", filterId: "suc-1" })
}));

const { InvoicingManager } = await import("./InvoicingManager");

let container: HTMLDivElement;
let root: Root;
const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  db.state.settings = null;
  db.state.upserts = [];
  db.state.invoices = [];
  db.state.rpcs = [];
  db.state.invoked = [];
  db.state.invokeError = null;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  container.remove();
});

async function render() {
  await act(async () => { root.render(<InvoicingManager />); });
  await flush();
}

function input(label: string): HTMLInputElement {
  const found = [...container.querySelectorAll("label")].find((l) => l.textContent?.trim() === label);
  if (!found) throw new Error(`No está el campo «${label}»`);
  return container.querySelector(`#${CSS.escape(found.htmlFor)}`) as HTMLInputElement;
}

async function type(label: string, value: string) {
  const el = input(label);
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  await act(async () => { setter?.call(el, value); el.dispatchEvent(new Event("input", { bubbles: true })); });
}

async function check(text: string) {
  const box = [...container.querySelectorAll("label.casilla")].find((l) => l.textContent?.includes(text))?.querySelector("input");
  if (!box) throw new Error(`No está la casilla «${text}»`);
  await act(async () => { box.click(); });
}

const saveButton = () => [...container.querySelectorAll("button")].find((b) => b.textContent?.includes("Guardar datos fiscales")) as HTMLButtonElement;

describe("Facturación: datos fiscales de la sucursal", () => {
  it("no deja activar sin punto de venta y avisa por qué", async () => {
    await render();
    await type("CUIT", "20-12345678-6");
    await check("Facturar las ventas de Centro");
    expect(container.textContent).toContain("hace falta el punto de venta");
    expect(saveButton().disabled).toBe(true);
  });

  it("guarda la fila de la sucursal con el CUIT sin guiones", async () => {
    await render();
    await type("CUIT", "20-12345678-6");
    await type("Punto de venta", "3");
    await check("Facturar las ventas de Centro");
    const form = saveButton().closest("form")!;
    await act(async () => { form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    await flush();
    expect(db.state.upserts).toEqual([{ branch_id: "suc-1", enabled: true, cuit: "20123456786", tax_condition: "monotributo", point_of_sale: 3, environment: "homologacion" }]);
    expect(container.textContent).toContain("Centro factura desde ahora");
  });
});

describe("Facturación: últimas facturas", () => {
  it("muestra estado en palabras y deja reenviar sólo la rechazada", async () => {
    db.state.invoices = [
      { id: "f1", status: "rejected", voucher_type: 11, point_of_sale: 3, voucher_number: null, total_amount: 2400, last_error: "Punto de venta inexistente", created_at: "2026-11-29T15:00:00Z", environment: "homologacion" },
      { id: "f2", status: "authorized", voucher_type: 11, point_of_sale: 3, voucher_number: 12, total_amount: 900, last_error: null, created_at: "2026-11-29T14:00:00Z", environment: "produccion" }
    ];
    await render();
    expect(container.textContent).toContain("Rechazada");
    expect(container.textContent).toContain("Punto de venta inexistente");
    expect(container.textContent).toContain("Factura C 00003-00000012");
    const resend = [...container.querySelectorAll("button")].filter((b) => b.textContent === "Reenviar");
    expect(resend).toHaveLength(1);
    await act(async () => { resend[0]!.click(); });
    await flush();
    expect(db.state.rpcs).toEqual([["retry_invoice", { p_invoice_id: "f1" }]]);
  });
});

describe("Facturación: emitir sin esperar al cron", () => {
  it("con pendientes, llama a la función de servidor y muestra el resultado", async () => {
    db.state.invoices = [{ id: "f1", status: "pending", voucher_type: 11, point_of_sale: 3, voucher_number: null, total_amount: 2400, last_error: null, created_at: "2026-11-29T15:00:00Z", environment: "homologacion" }];
    await render();
    const button = [...container.querySelectorAll("button")].find((b) => b.textContent?.includes("Emitir pendientes ahora"))!;
    await act(async () => { button.click(); });
    await flush();
    expect(db.state.invoked).toEqual(["arca-facturar"]);
    expect(container.textContent).toContain("Emitidas: 1. Rechazadas: 0.");
  });

  it("si la función no responde, lo dice (no queda como si no hubiera pasado nada)", async () => {
    db.state.invoices = [{ id: "f1", status: "pending", voucher_type: 11, point_of_sale: 3, voucher_number: null, total_amount: 2400, last_error: null, created_at: "2026-11-29T15:00:00Z", environment: "homologacion" }];
    db.state.invokeError = { message: "Failed to send a request to the Edge Function" };
    await render();
    const button = [...container.querySelectorAll("button")].find((b) => b.textContent?.includes("Emitir pendientes ahora"))!;
    await act(async () => { button.click(); });
    await flush();
    expect(container.textContent).toContain("No se pudo hablar con la función de facturación: Failed to send a request to the Edge Function");
  });

  it("sin pendientes no ofrece emitir", async () => {
    await render();
    expect(container.textContent).not.toContain("Emitir pendientes ahora");
  });
});

