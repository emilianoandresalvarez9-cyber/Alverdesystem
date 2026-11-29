import { describe, expect, it } from "vitest";
import {
  EMPTY_PRICE_FILTERS,
  UNCATEGORIZED,
  availabilityBadge,
  availabilityNote,
  categoriesOf,
  changedPresentations,
  countText,
  filterProducts,
  findProduct,
  liveOffer,
  groupByCategory,
  groupProducts,
  parseAvailability,
  priceText,
  updatedLabel,
  type PriceRow
} from "./priceList";

const row = (patch: Partial<PriceRow>): PriceRow => ({
  presentation_id: "c1", product_id: "f1", product_name: "Almendras", brand_name: "Del local", category_name: "Frutos secos",
  presentation_name: "Bolsa 250 g", sold_by_weight: false, price: 4000, availability: "disponible", ...patch
});

const rows: PriceRow[] = [
  row({}),
  row({ presentation_id: "c2", presentation_name: "Granel", sold_by_weight: true, price: "14.80", availability: "ultimas" }),
  row({ presentation_id: "c3", product_id: "f2", product_name: "Café molido", brand_name: null, category_name: "Infusiones", presentation_name: "Frasco 200 g", price: 6100, availability: "sin_stock" }),
  row({ presentation_id: "c4", product_id: "f3", product_name: "Yerba", brand_name: "", category_name: null, presentation_name: "Paquete", price: 3200, availability: "disponible" })
];

describe("groupProducts", () => {
  it("agrupa las presentaciones por producto y conserva el orden de la base", () => {
    const products = groupProducts(rows);
    expect(products.map((p) => p.name)).toEqual(["Almendras", "Café molido", "Yerba"]);
    expect(products[0]!.presentations.map((p) => p.name)).toEqual(["Bolsa 250 g", "Granel"]);
    expect(products[0]!.presentations[1]).toEqual({ id: "c2", name: "Granel", soldByWeight: true, price: 14.8, availability: "ultimas" });
  });

  it("marca y rubro vacíos quedan en null, y descarta precios inválidos o en cero", () => {
    const products = groupProducts([...rows, row({ presentation_id: "c9", product_id: "f9", price: 0 }), row({ presentation_id: "c8", product_id: "f8", price: "x" })]);
    expect(products.find((p) => p.id === "f3")).toMatchObject({ brand: null, category: null });
    expect(products.some((p) => p.id === "f9" || p.id === "f8")).toBe(false);
  });
});

describe("parseAvailability", () => {
  it("un valor desconocido no promete stock", () => {
    expect(parseAvailability("disponible")).toBe("disponible");
    expect(parseAvailability("ultimas")).toBe("ultimas");
    expect(parseAvailability("sin_stock")).toBe("sin_stock");
    expect(parseAvailability("muchisimo")).toBe("sin_stock");
    expect(parseAvailability(null)).toBe("sin_stock");
  });
});

describe("filterProducts", () => {
  const products = groupProducts(rows);

  it("busca sin acentos ni mayúsculas, por producto, marca, rubro o presentación", () => {
    expect(filterProducts(products, { ...EMPTY_PRICE_FILTERS, search: "CAFE" }).map((p) => p.name)).toEqual(["Café molido"]);
    expect(filterProducts(products, { ...EMPTY_PRICE_FILTERS, search: "del local" }).map((p) => p.name)).toEqual(["Almendras"]);
    expect(filterProducts(products, { ...EMPTY_PRICE_FILTERS, search: "frasco" }).map((p) => p.name)).toEqual(["Café molido"]);
    expect(filterProducts(products, { ...EMPTY_PRICE_FILTERS, search: "almendras granel" })).toHaveLength(1);
    expect(filterProducts(products, { ...EMPTY_PRICE_FILTERS, search: "almendras frasco" })).toHaveLength(0);
  });

  it("filtra por rubro", () => {
    expect(filterProducts(products, { ...EMPTY_PRICE_FILTERS, category: "Infusiones" }).map((p) => p.name)).toEqual(["Café molido"]);
  });

  it("«sólo con stock» quita las presentaciones agotadas y los productos que quedan vacíos", () => {
    const available = filterProducts(products, { ...EMPTY_PRICE_FILTERS, onlyAvailable: true });
    expect(available.map((p) => p.name)).toEqual(["Almendras", "Yerba"]);
    expect(products).toHaveLength(3); // no modifica la lista original
  });

  it("sin filtros devuelve todo", () => {
    expect(filterProducts(products, EMPTY_PRICE_FILTERS)).toHaveLength(3);
  });
});

describe("textos", () => {
  it("rubros en orden alfabético y sin repetir", () => {
    expect(categoriesOf(groupProducts(rows))).toEqual(["Frutos secos", "Infusiones"]);
  });

  it("precio por unidad, y por kilo en balanza (la base guarda por gramo)", () => {
    expect(priceText({ price: 4000, soldByWeight: false })).toBe("$4.000");
    expect(priceText({ price: 14.8, soldByWeight: true })).toBe("$14.800/kg");
    expect(priceText({ price: 3200.5, soldByWeight: false })).toBe("$3.200,50");
  });

  it("la disponibilidad se dice con palabras; en balanza no habla de unidades", () => {
    expect(availabilityBadge({ availability: "disponible", soldByWeight: false })).toEqual({ text: "Disponible", tone: "exito" });
    expect(availabilityBadge({ availability: "ultimas", soldByWeight: false })).toEqual({ text: "Últimas unidades", tone: "aviso" });
    expect(availabilityBadge({ availability: "ultimas", soldByWeight: true })).toEqual({ text: "Queda poco", tone: "aviso" });
    expect(availabilityBadge({ availability: "sin_stock", soldByWeight: true })).toEqual({ text: "Sin stock", tone: "neutro" });
  });

  it("hace cuánto se actualizó", () => {
    const t = 1_000_000;
    expect(updatedLabel(t, t + 20_000)).toBe("Actualizado recién");
    expect(updatedLabel(t, t + 60_000)).toBe("Actualizado hace 1 minuto");
    expect(updatedLabel(t, t + 12 * 60_000)).toBe("Actualizado hace 12 minutos");
    expect(updatedLabel(t, t + 3 * 3_600_000)).toBe("Actualizado hace más de una hora");
    expect(updatedLabel(t, t - 5_000)).toBe("Actualizado recién"); // reloj del equipo atrasado
  });

  it("cuenta de productos", () => {
    expect(countText(1, 1)).toBe("1 producto");
    expect(countText(7, 7)).toBe("7 productos");
    expect(countText(2, 7)).toBe("2 productos de 7");
  });
});

describe("changedPresentations", () => {
  const before = groupProducts(rows);

  it("la primera lista no resalta nada", () => {
    expect(changedPresentations(null, before).size).toBe(0);
  });

  it("detecta cambio de precio y de disponibilidad; lo nuevo y lo igual no se resaltan", () => {
    const after = groupProducts([
      row({ price: 4300 }),
      row({ presentation_id: "c2", presentation_name: "Granel", sold_by_weight: true, price: "14.80", availability: "sin_stock" }),
      row({ presentation_id: "c3", product_id: "f2", product_name: "Café molido", price: 6100, availability: "sin_stock" }),
      row({ presentation_id: "c7", product_id: "f7", product_name: "Nuevo", price: 100 })
    ]);
    expect([...changedPresentations(before, after)].sort()).toEqual(["c1", "c2"]);
  });
});

describe("groupByCategory y availabilityNote: la lista como la de un local", () => {
  const products = groupProducts(rows);

  it("agrupa por rubro en orden alfabético y deja lo que no tiene rubro al final", () => {
    const groups = groupByCategory(products);
    expect(groups.map((g) => g.category)).toEqual(["Frutos secos", "Infusiones", UNCATEGORIZED]);
    expect(groups[2]!.products.map((p) => p.name)).toEqual(["Yerba"]);
    expect(groupByCategory([])).toEqual([]);
  });

  it("lo disponible no lleva texto; se avisan sólo las excepciones", () => {
    expect(availabilityNote({ availability: "disponible", soldByWeight: false })).toBeNull();
    expect(availabilityNote({ availability: "ultimas", soldByWeight: false })).toBe("Últimas unidades");
    expect(availabilityNote({ availability: "ultimas", soldByWeight: true })).toBe("Queda poco");
    expect(availabilityNote({ availability: "sin_stock", soldByWeight: false })).toBe("Sin stock");
  });
});

describe("findProduct y liveOffer: lo que la vitrina toma de la lista", () => {
  const product = (name: string, brand: string | null, presentations: Array<[string, number, "disponible" | "ultimas" | "sin_stock", boolean?]>) => ({
    id: name, name, brand, category: null,
    presentations: presentations.map(([pname, price, availability, soldByWeight], i) => ({ id: `${name}-${i}`, name: pname, price, availability, soldByWeight: soldByWeight ?? false }))
  });
  const list = [
    product("Tofu ahumado", "Tofu Manía", [["Paquete 300 g", 5700, "disponible"]]),
    product("Tofu firme", "Tofu Manía", [["Paquete 300 g", 5200, "ultimas"]]),
    product("Barra Integra maní y chocolate", "Integra", [["Caja x12", 22000, "disponible"], ["Barra 45 g", 2100, "sin_stock"]]),
    product("Almendras peladas", null, [["Granel", 20.4, "disponible", true]])
  ];

  it("encuentra por palabras del nombre y la marca, sin importar acentos ni mayúsculas", () => {
    expect(findProduct(list, "tofu firme")?.name).toBe("Tofu firme");
    expect(findProduct(list, "BARRA íntegra mani")?.name).toBe("Barra Integra maní y chocolate");
    expect(findProduct(list, "tofu manía")?.name).toBe("Tofu ahumado");
  });

  it("no encuentra nada si falta una palabra o no se pide nada", () => {
    expect(findProduct(list, "tofu de garbanzos")).toBeNull();
    expect(findProduct(list, "  ")).toBeNull();
  });

  it("ofrece la presentación más barata que hay hoy, con su aviso", () => {
    expect(liveOffer(list[1]!)).toEqual({ presentation: "Paquete 300 g", price: "$5.200", note: "Últimas unidades" });
    expect(liveOffer(list[2]!)).toEqual({ presentation: "Caja x12", price: "$22.000", note: null });
    expect(liveOffer(list[3]!)).toEqual({ presentation: "Granel", price: "$20.400/kg", note: null });
  });

  it("si no queda ninguna, muestra la más barata como sin stock; sin producto, nada", () => {
    const agotado = product("Kombucha", null, [["Botella 1 L", 9000, "sin_stock"], ["Botella 330 ml", 3500, "sin_stock"]]);
    expect(liveOffer(agotado)).toEqual({ presentation: "Botella 330 ml", price: "$3.500", note: "Sin stock" });
    expect(liveOffer(null)).toBeNull();
  });
});
