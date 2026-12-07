// Foto por producto: reglas puras (carga de a una y en cantidad por código de barras).

export const PRODUCT_PHOTO_BUCKET = "productos";

/** Extensiones que se aceptan en la carga en cantidad (la foto se pasa a WebP antes de subir). */
const PHOTO_EXTENSIONS = /\.(webp|png|jpe?g)$/i;

/**
 * El código de barras que trae el nombre del archivo: «7791293043937.png» → "7791293043937".
 * Se toleran espacios y una copia numerada del sistema operativo («7791293043937 (1).jpg»).
 * Devuelve null si el nombre no es un código (6 a 14 dígitos) o la extensión no es de foto.
 */
export function barcodeFromFileName(name: string): string | null {
  if (!PHOTO_EXTENSIONS.test(name)) return null;
  const base = name.replace(/^.*[\\/]/, "").replace(PHOTO_EXTENSIONS, "").replace(/\s*\(\d+\)$/, "").replace(/\s+/g, "");
  return /^\d{6,14}$/.test(base) ? base : null;
}

export type BulkProduct = { id: string; name: string; manufacturer_barcode: string | null; photo_path: string | null };
export type BulkMatch<F> = { file: F; barcode: string; product: BulkProduct; replaces: boolean };
export type BulkPlan<F> = {
  /** Se suben: un archivo por producto. */
  matched: BulkMatch<F>[];
  /** El nombre es un código, pero ningún producto activo lo tiene. */
  unknown: { file: F; barcode: string }[];
  /** El nombre no es un código de barras. */
  invalid: F[];
  /** Más de un archivo para el mismo código: se usa el primero. */
  repeated: { file: F; barcode: string }[];
};

/** Arma qué foto va a qué producto, sin subir nada. */
export function planBulkPhotos<F extends { name: string }>(files: readonly F[], products: readonly BulkProduct[]): BulkPlan<F> {
  const byBarcode = new Map<string, BulkProduct>();
  for (const product of products) {
    const code = product.manufacturer_barcode?.trim();
    if (code && !byBarcode.has(code)) byBarcode.set(code, product);
  }
  const plan: BulkPlan<F> = { matched: [], unknown: [], invalid: [], repeated: [] };
  const seen = new Set<string>();
  for (const file of files) {
    const barcode = barcodeFromFileName(file.name);
    if (!barcode) { plan.invalid.push(file); continue; }
    if (seen.has(barcode)) { plan.repeated.push({ file, barcode }); continue; }
    seen.add(barcode);
    const product = byBarcode.get(barcode);
    if (!product) { plan.unknown.push({ file, barcode }); continue; }
    plan.matched.push({ file, barcode, product, replaces: product.photo_path !== null });
  }
  return plan;
}
