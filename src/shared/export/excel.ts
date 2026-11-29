/**
 * Utilidad genérica para exportar tablas a Excel (CSV con BOM UTF-8).
 * RF-05, T-14.
 */

type Cell = string | number | boolean | null | undefined;

/**
 * Celda tal como la tiene que leer Excel en español (prueba en local del 29/11):
 * - Importes con coma decimal («3200,00»): con punto Excel los tomaba como texto y no sumaban.
 * - Códigos de barras largos como texto (="779…"): si no, Excel los mostraba como 7,79E+12.
 * - Un texto que empieza con = + - @ se abriría como fórmula: va con un apóstrofo adelante.
 */
export function excelCell(cell: Cell): string {
  if (cell === null || cell === undefined) return "";
  const text = String(cell);
  if (typeof cell === "number" || /^-?\d+\.\d+$/.test(text)) return text.replace(".", ",");
  if (/^-?\d+$/.test(text)) return text.length >= 8 ? `="${text}"` : text;
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

export function exportToExcel(
  headers: string[],
  rows: Cell[][],
  filename: string
) {
  const allRows: string[][] = [headers, ...rows.map(row => row.map(excelCell))];

  // Generar CSV con BOM UTF-8 para que Excel lo abra correctamente
  const csv = "\uFEFF" + allRows.map(row =>
    row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(";")
  ).join("\r\n");

  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${filename}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
