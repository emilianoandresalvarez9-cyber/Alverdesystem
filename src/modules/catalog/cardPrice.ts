import { effectivePrice, type PricedPresentation } from "./branchPricing";
import { pricePerKiloFromGram } from "./scalePricing";

type CardPresentation = PricedPresentation & { active: boolean; sold_by_weight: boolean };

/**
 * El precio que muestra la tarjeta cerrada del catálogo. Con envases, «desde» el más barato.
 * Si el producto sólo se vende a granel, el precio por kilo: antes la tarjeta quedaba sin precio
 * y había que abrirla para saber a cuánto estaba.
 */
export type CardPrice = { kind: "unit"; value: number } | { kind: "kilo"; value: number } | null;

export function cardPrice(presentations: CardPresentation[], branchId: string | null | undefined): CardPrice {
  const lowest = (byWeight: boolean) => presentations
    .filter((p) => p.active && p.sold_by_weight === byWeight)
    .map((p) => effectivePrice(p, branchId))
    .filter((price) => price > 0)
    .sort((a, b) => a - b)[0];

  const unit = lowest(false);
  if (unit !== undefined) return { kind: "unit", value: unit };
  const gram = lowest(true);
  return gram === undefined ? null : { kind: "kilo", value: pricePerKiloFromGram(gram) };
}
