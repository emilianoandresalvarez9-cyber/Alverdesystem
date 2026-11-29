import { describe, expect, it } from "vitest";
import { loadErrorMessage } from "./loadError";

describe("D-04: un error de carga se avisa en vez de mostrar la lista vacía", () => {
  it("sin errores no hay aviso", () => {
    expect(loadErrorMessage("los filtros", { error: null }, { error: null })).toBeNull();
  });

  it("con un error, el aviso nombra qué no se cargó y el motivo", () => {
    expect(loadErrorMessage("las marcas, rubros o proveedores", { error: null }, { error: { message: "permission denied" } }))
      .toBe("No se pudieron cargar las marcas, rubros o proveedores: permission denied");
  });

  it("con varios errores, muestra el primero", () => {
    expect(loadErrorMessage("los filtros", { error: { message: "uno" } }, { error: { message: "dos" } }))
      .toBe("No se pudieron cargar los filtros: uno");
  });
});
