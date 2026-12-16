import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabase } from "../supabase/client";

export interface BackupData {
  timestamp: string;
  version: string;
  tables: Record<string, Record<string, unknown>[]>;
  /**
   * Tablas de la lista que la base no tiene (por ejemplo, el sitio se publicó antes de aplicar la
   * migración que las crea). La copia sale igual, con las demás, y estas quedan anotadas.
   */
  missingTables?: string[];
}

/**
 * Todas las tablas con datos del negocio (RF-41). Antes faltaban marcas, rubros, etiquetas,
 * sucursales, cajas, turnos, faltantes, precios e historial: la copia no alcanzaba para
 * reconstruir nada. Es una exportación de datos; para restaurar la base se sigue
 * docs/runbooks/restaurar-base.md, nunca desde el navegador (P17).
 */
export const TABLES_TO_BACKUP = [
  "branches",
  "registers",
  "brands",
  "categories",
  "labels",
  "suppliers",
  "products",
  "product_labels",
  "showcase_items",
  "product_presentations",
  "price_update_batches",
  "product_price_history",
  "supplier_products",
  "pricing_settings",
  "category_price_multipliers",
  "branch_prices",
  "profiles",
  "stock_lots",
  "stock_movements",
  "stock_transfers",
  "stock_warnings",
  "customers",
  "credit_movements",
  "cash_shifts",
  "sales",
  "sale_items",
  "fiscal_settings",
  "invoices",
  "missing_items",
  "customer_orders",
  "audit_history",
  "offline_operations"
] as const;

/** Clave primaria de las tablas que no la tienen en `id`: el orden estable que necesita la paginación. */
const PRIMARY_KEYS: Record<string, string[]> = {
  branch_prices: ["branch_id", "presentation_id"],
  category_price_multipliers: ["category_id"],
  product_labels: ["product_id", "label_id"]
};

export const BACKUP_PAGE_SIZE = 1000;

/** Error al leer una tabla, con el código que devolvió la base (o PostgREST). */
export class TableReadError extends Error {
  constructor(readonly table: string, detail: string, readonly code?: string) {
    super(`${table}: ${detail}`);
    this.name = "TableReadError";
  }
}

/**
 * La tabla no existe en la base: PostgREST responde PGRST205 («Could not find the table … in the
 * schema cache») y PostgreSQL 42P01. Cualquier otro error (permisos, red) sigue cortando la copia.
 */
export function isMissingTable(error: unknown): boolean {
  return error instanceof TableReadError && (error.code === "PGRST205" || error.code === "42P01");
}

/**
 * Todas las filas de una tabla. Supabase devuelve como mucho 1000 filas por pedido (max_rows) y una
 * copia de `select("*")` salía cortada sin aviso. Se pide por páginas ordenadas por la clave primaria
 * hasta recibir una vacía, así no depende del tope que tenga configurado el servidor.
 */
export async function fetchAllRows(client: SupabaseClient, table: string, pageSize = BACKUP_PAGE_SIZE): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = [];
  for (;;) {
    let query = client.from(table).select("*");
    for (const column of PRIMARY_KEYS[table] ?? ["id"]) query = query.order(column, { ascending: true });
    const { data, error } = await query.range(rows.length, rows.length + pageSize - 1);
    if (error) throw new TableReadError(table, error.message, error.code);
    if (!data || data.length === 0) return rows;
    rows.push(...(data as Record<string, unknown>[]));
  }
}

/**
 * Genera un objeto con todos los datos de las tablas principales (RF-41)
 */
export async function generateFullBackup(): Promise<BackupData> {
  // Las tablas se recorren por nombre: cliente sin tipos de tabla, sólo para exportar.
  const supabase = getSupabase() as unknown as SupabaseClient;
  const backup: BackupData = {
    timestamp: new Date().toISOString(),
    version: "1.0.0",
    tables: {}
  };

  const missing: string[] = [];
  for (const table of TABLES_TO_BACKUP) {
    try {
      backup.tables[table] = await fetchAllRows(supabase, table);
    } catch (error) {
      // Una tabla nueva cuya migración todavía no se aplicó no tiene que dejar al local sin copia.
      if (isMissingTable(error)) {
        missing.push(table);
        continue;
      }
      throw new Error(`Fallo critico exportando la tabla ${error instanceof Error ? error.message : table}`);
    }
  }

  if (missing.length > 0) backup.missingTables = missing;
  return backup;
}

/**
 * Convierte filas a CSV para Excel (RF-43). Excel en español separa columnas con «;» (la coma es
 * el separador decimal) y necesita la marca BOM para leer los acentos como UTF-8: con coma y sin
 * BOM, cada fila caía en una sola celda y «Almacén» se veía «AlmacÃ©n». Mismo formato que
 * `src/shared/export/excel.ts`.
 */
/** «2026-11-29T05:05:59.284+00:00» → «2026-11-29 02:05:59», en la hora del equipo. */
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/;
export function localTimestamp(text: string): string {
  if (!TIMESTAMP.test(text)) return text;
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) return text;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/** Columnas de códigos y teléfonos: Excel las convierte en número y pierde los ceros o las muestra como 7,79E+12. */
const CODE_COLUMN = /barcode|_code$|phone/;
/** Texto que Excel tomaría como fórmula. */
const FORMULA_START = /^[=+\-@\t\r]/;

/**
 * CSV para Excel en español (RF-43, C-02): punto y coma, CRLF y BOM. Las fechas van en la hora
 * del equipo (la base las guarda en UTC), los números con coma decimal, los códigos y teléfonos
 * como texto (="0779…") y nada que empiece con = + - @ se abre como fórmula. Es para mirar o
 * imprimir: para recuperar datos se usa el respaldo JSON, que no pasa por acá.
 */
export function jsonToCSV(data: Record<string, unknown>[]): string {
  if (!data || data.length === 0) return "";
  const headers = Object.keys(data[0] || {});
  const quote = (text: string) => `"${text.replace(/"/g, '""')}"`;
  const cell = (value: unknown, header?: string) => {
    if (value === null || value === undefined) return '""';
    if (typeof value === "object") return quote(JSON.stringify(value));
    const text = String(value);
    if (header && CODE_COLUMN.test(header) && text !== "") return quote(`="${text.replace(/"/g, "")}"`);
    // Números con coma decimal, como los lee Excel en español.
    if (typeof value === "number") return quote(text.replace(".", ","));
    if (typeof value !== "string") return quote(text);
    // Un texto que empieza con = + - @ se abriría como fórmula: va con un apóstrofo adelante.
    return quote(FORMULA_START.test(text) ? `'${text}` : localTimestamp(text));
  };
  const lines = [headers.map((header) => cell(header)).join(";"), ...data.map((row) => headers.map((header) => cell(row[header], header)).join(";"))];
  return "\uFEFF" + lines.join("\r\n");
}

/**
 * Descarga el contenido en formato archivo (CSV o JSON)
 */
export function downloadFile(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Guarda el backup automaticamente en el disco mediante File System Access API (RF-42)
 */
export async function saveBackupToDisk(backup: BackupData, directoryHandle?: FileSystemDirectoryHandle): Promise<boolean> {
  let writable: FileSystemWritableFileStream | undefined;
  try {
    const jsonString = JSON.stringify(backup, null, 2);
    
    // Si tenemos permiso en un directorio (Drive, pendrive) guardamos ahi
    if (directoryHandle && directoryHandle.getFileHandle) {
      const filename = `alverde-backup-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
      const fileHandle = await directoryHandle.getFileHandle(filename, { create: true });
      writable = await fileHandle.createWritable();
      await writable.write(jsonString);
      await writable.close();
      return true;
    }
    
    // Fallback: descarga manual
    downloadFile(jsonString, `alverde-backup-manual.json`, "application/json");
    return true;
  } catch (error) {
    if (writable) {
      try {
        await writable.abort();
      } catch {
        // Mantener el error original y evitar que un fallo de limpieza lo oculte.
      }
    }
    console.error("Error al guardar backup:", error);
    return false;
  }
}
