import { beforeEach, describe, expect, it, vi } from "vitest";

const created = vi.hoisted(() => ({ calls: [] as unknown[] }));
vi.mock("./api", () => ({
  CustomerCreateError: class extends Error { localId = ""; },
  createCustomer: async (input: unknown) => { created.calls.push(input); return "local-1"; }
}));

const { submitNewCustomer } = await import("./submitCustomer");

describe("alta de cliente con tope", () => {
  beforeEach(() => { created.calls = []; });

  it("«50.000» es un tope de cincuenta mil, no de cincuenta", async () => {
    expect(await submitNewCustomer({ name: "Ana", phone: "", limit: "50.000" }, true)).toEqual({ status: "created", localId: "local-1" });
    expect(created.calls).toEqual([{ name: "Ana", phone: "", creditLimit: 50000 }]);
  });

  it("un tope ilegible no crea el cliente", async () => {
    const outcome = await submitNewCustomer({ name: "Ana", phone: "", limit: "50k" }, true);
    expect(outcome.status).toBe("failed");
    expect(created.calls).toEqual([]);
  });
});
