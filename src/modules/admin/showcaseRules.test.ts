import { describe, expect, it } from "vitest";
import { cleanStory, fitInside, matchProducts, itemsOf, moveItem, nextPosition, photoPath, photoProblem, type ShowcaseItem } from "./showcaseRules";

const item = (id: string, section: ShowcaseItem["section"], position: number): ShowcaseItem =>
  ({ id, section, product_id: `p-${id}`, position, photo_path: null, story: null });
const items = [item("a", "destacados", 0), item("b", "destacados", 1), item("c", "destacados", 2), item("n", "novedades", 0)];

describe("itemsOf y nextPosition", () => {
  it("separa por vitrina y respeta el orden", () => {
    expect(itemsOf([items[2]!, items[0]!, items[3]!], "destacados").map((i) => i.id)).toEqual(["a", "c"]);
  });

  it("el nuevo va al final; en una vitrina vacía, primero", () => {
    expect(nextPosition(items, "destacados")).toBe(3);
    expect(nextPosition([], "novedades")).toBe(0);
  });
});

describe("moveItem", () => {
  it("sube uno y devuelve sólo las posiciones que cambian", () => {
    expect(moveItem(items, "c", -1)).toEqual([{ id: "c", position: 1 }, { id: "b", position: 2 }]);
  });

  it("en el borde no cambia nada", () => {
    expect(moveItem(items, "a", -1)).toEqual([]);
    expect(moveItem(items, "c", 1)).toEqual([]);
  });

  it("no mezcla vitrinas", () => {
    expect(moveItem(items, "n", 1)).toEqual([]);
  });

  it("ordena desde cero aunque las posiciones tengan huecos", () => {
    const gaps = [item("x", "novedades", 3), item("y", "novedades", 7)];
    expect(moveItem(gaps, "y", -1)).toEqual([{ id: "y", position: 0 }, { id: "x", position: 1 }]);
  });
});

describe("fotos", () => {
  it("acepta WebP, PNG y JPG", () => {
    expect(photoProblem({ type: "image/jpeg", size: 3_000_000 })).toBeNull();
    expect(photoProblem({ type: "image/gif", size: 1000 })).toBe("La foto tiene que ser WebP, PNG o JPG.");
    expect(photoProblem({ type: "image/png", size: 30 * 1024 * 1024 })).toMatch(/20 MB/);
  });

  it("guarda en la carpeta del producto con un nombre nuevo", () => {
    expect(photoPath("ABC-123", 1700000000000)).toBe("abc-123/1700000000000.webp");
    expect(photoPath("abc", 1, "jpg")).toBe("abc/1.jpg");
  });

  it("achica al lado más largo sin deformar, y no agranda", () => {
    expect(fitInside(1800, 1200)).toEqual({ width: 900, height: 600 });
    expect(fitInside(600, 1200)).toEqual({ width: 450, height: 900 });
    expect(fitInside(400, 300)).toEqual({ width: 400, height: 300 });
  });
});

describe("cleanStory", () => {
  it("limpia espacios y deja vacío como sin texto", () => {
    expect(cleanStory("  Sin   azúcar. ")).toBe("Sin azúcar.");
    expect(cleanStory("   ")).toBeNull();
  });

  it("corta en 240 caracteres", () => {
    expect(cleanStory("x".repeat(300))).toHaveLength(240);
  });
});

describe("matchProducts", () => {
  const list = [{ name: "Leche de almendras", brand: "Pampa Vida" }, { name: "Tofu", brand: "Tofu Manía" }, { name: "Maní tostado", brand: null }];
  it("busca en nombre y marca, con todas las palabras y sin tildes", () => {
    expect(matchProducts(list, "pampa leche").map((p) => p.name)).toEqual(["Leche de almendras"]);
    expect(matchProducts(list, "MANI").map((p) => p.name)).toEqual(["Tofu", "Maní tostado"]);
  });
  it("sin búsqueda devuelve todos", () => {
    expect(matchProducts(list, "  ")).toHaveLength(3);
  });
});
