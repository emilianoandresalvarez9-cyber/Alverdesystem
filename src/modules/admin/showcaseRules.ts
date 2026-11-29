// Vitrinas del sitio público: reglas puras de la pantalla de Administración.

export type ShowcaseSection = "destacados" | "novedades";

export const SHOWCASE_SECTIONS: readonly { id: ShowcaseSection; label: string; help: string }[] = [
  { id: "destacados", label: "Destacados", help: "Lo que más sale del local." },
  { id: "novedades", label: "Novedades", help: "Lo último que entró." }
];

/** Cuántos productos entran en cada vitrina: más que esto ya no se recorre. */
export const SHOWCASE_LIMIT = 8;
export const STORY_LIMIT = 240;
/** El lado más largo de la foto guardada, en px: suficiente para la vitrina y liviana. */
export const PHOTO_MAX_SIDE = 900;
export const PHOTO_MAX_BYTES = 2 * 1024 * 1024;
export const PHOTO_TYPES = ["image/webp", "image/png", "image/jpeg"] as const;

export type ShowcaseItem = {
  id: string;
  section: ShowcaseSection;
  product_id: string;
  position: number;
  photo_path: string | null;
  story: string | null;
};

/** Los de una vitrina, en el orden en que se ven. */
export function itemsOf<T extends ShowcaseItem>(items: readonly T[], section: ShowcaseSection): T[] {
  return items.filter((item) => item.section === section).sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
}

/** El lugar para uno nuevo: al final. */
export function nextPosition(items: readonly ShowcaseItem[], section: ShowcaseSection): number {
  const own = itemsOf(items, section);
  return own.length === 0 ? 0 : Math.max(...own.map((item) => item.position)) + 1;
}

/**
 * Subir o bajar uno: devuelve las posiciones nuevas (0, 1, 2…) de toda la vitrina, sólo de las
 * que cambian. En el borde no hay cambios.
 */
export function moveItem(items: readonly ShowcaseItem[], id: string, step: -1 | 1): { id: string; position: number }[] {
  const target = items.find((item) => item.id === id);
  if (!target) return [];
  const own = itemsOf(items, target.section);
  const from = own.findIndex((item) => item.id === id);
  const to = from + step;
  if (to < 0 || to >= own.length) return [];
  const reordered = [...own];
  [reordered[from], reordered[to]] = [reordered[to]!, reordered[from]!];
  return reordered.flatMap((item, position) => (item.position === position ? [] : [{ id: item.id, position }]));
}

/** Qué está mal en la foto elegida, o null si sirve. */
export function photoProblem(file: { type: string; size: number }): string | null {
  if (!(PHOTO_TYPES as readonly string[]).includes(file.type)) return "La foto tiene que ser WebP, PNG o JPG.";
  // La foto se achica antes de subirla; esto sólo frena archivos absurdos.
  if (file.size > 20 * 1024 * 1024) return "La foto pesa más de 20 MB. Elegí una más chica.";
  return null;
}

/** Dónde se guarda la foto: una carpeta por producto y un nombre nuevo por cada subida. */
export function photoPath(productId: string, now: number, extension: "webp" | "jpg" = "webp"): string {
  return `${productId.toLowerCase()}/${now}.${extension}`;
}

/** Texto limpio para guardar: sin espacios de más; vacío es sin texto. */
export function cleanStory(text: string): string | null {
  const clean = text.trim().replace(/\s+/g, " ");
  return clean ? clean.slice(0, STORY_LIMIT) : null;
}

/** Tamaño final de la foto achicada, manteniendo la proporción. */
export function fitInside(width: number, height: number, maxSide = PHOTO_MAX_SIDE): { width: number; height: number } {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

const fold = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Productos cuyo nombre o marca tienen todas las palabras buscadas, sin importar tildes. */
export function matchProducts<T extends { name: string; brand: string | null }>(products: readonly T[], search: string): T[] {
  const words = fold(search).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...products];
  return products.filter((product) => {
    const text = fold(`${product.name} ${product.brand ?? ""}`);
    return words.every((word) => text.includes(word));
  });
}
