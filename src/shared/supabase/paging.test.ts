import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fetchAllPages } from "./paging";

/** Servidor de mentira con tope de filas por pedido, como `max_rows` de Supabase. */
function server(total: number, maxRows = 1000) {
  const calls: [number, number][] = [];
  const page = async (from: number, to: number) => {
    calls.push([from, to]);
    const end = Math.min(to + 1, from + maxRows, total);
    return { data: Array.from({ length: Math.max(0, end - from) }, (_, i) => ({ n: from + i })), error: null };
  };
  return { calls, page };
}

describe("fetchAllPages (C-01): listas completas aunque pasen el tope de 1000", () => {
  it("trae 2.300 filas en tres pedidos, sin repetir ni saltear", async () => {
    const s = server(2300);
    const rows = await fetchAllPages(s.page);
    expect(rows).toHaveLength(2300);
    expect(new Set(rows.map((r) => r.n)).size).toBe(2300);
    expect(s.calls).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
  });

  it("con menos de una página hace un solo pedido", async () => {
    const s = server(250);
    expect(await fetchAllPages(s.page)).toHaveLength(250);
    expect(s.calls).toHaveLength(1);
  });

  it("con exactamente 1000 confirma con un pedido más que no hay otra página", async () => {
    const s = server(1000);
    expect(await fetchAllPages(s.page)).toHaveLength(1000);
    expect(s.calls).toEqual([[0, 999], [1000, 1999]]);
  });

  it("sin filas devuelve una lista vacía", async () => {
    expect(await fetchAllPages(server(0).page)).toEqual([]);
    expect(await fetchAllPages(async () => ({ data: null, error: null }))).toEqual([]);
  });

  it("si un pedido falla, falla todo: no devuelve una lista a medias", async () => {
    let n = 0;
    const page = async () => (++n === 1
      ? { data: Array.from({ length: 1000 }, (_, i) => ({ n: i })), error: null }
      : { data: null, error: { message: "se cortó" } });
    await expect(fetchAllPages(page)).rejects.toThrow("se cortó");
  });
});

describe("C-01: las pantallas que listaban sin paginar usan fetchAllPages", () => {
  const files = [
    "src/modules/catalog/useCatalog.ts",
    "src/modules/stock/useStockLots.ts",
    "src/modules/customers/api.ts",
    "src/modules/admin/ProductsManager.tsx",
    "src/modules/admin/BulkAssignPanel.tsx",
    "src/modules/fractioning/ShelfLifeManager.tsx",
    "src/modules/reports/ReportsDashboard.tsx",
    "src/modules/reports/MarginDashboard.tsx"
  ];
  for (const file of files) {
    it(file, () => {
      const source = readFileSync(join(process.cwd(), file), "utf8");
      expect(source).toMatch(/fetchAllPages\(/);
      expect(source).toMatch(/\.range\(from, to\)/);
    });
  }
});
