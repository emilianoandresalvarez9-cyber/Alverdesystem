import type { PresentationLookupResult } from "./types";

/**
 * E-08: «Cantidad a ingresar» no decía en qué unidad. En una presentación de Balanza la cantidad
 * es en gramos (o ml) y el «1» que se proponía era un gramo: se ingresaba casi nada sin darse
 * cuenta. En las demás es la cantidad de paquetes de esa presentación.
 */
export type RestockQuantityUnit = { suffix: string; help: string; initial: string };

export function restockQuantityUnit(presentation: Pick<PresentationLookupResult, "presentation_name" | "base_unit" | "sold_by_weight"> | null): RestockQuantityUnit {
  if (presentation?.sold_by_weight) {
    const millilitres = presentation.base_unit === "millilitre";
    return {
      suffix: millilitres ? "ml" : "g",
      help: millilitres ? "En mililitros: 1 litro son 1000 ml." : "En gramos: 1 kilo son 1000 g.",
      initial: ""
    };
  }
  return {
    suffix: "u.",
    help: presentation ? `Cuántas unidades de «${presentation.presentation_name}» entran.` : "Cuántas unidades entran.",
    initial: "1"
  };
}
