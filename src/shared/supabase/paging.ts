/**
 * Lee una consulta completa por páginas (C-01). Supabase devuelve como mucho `max_rows` filas por
 * pedido (1000) y no avisa: una lista de 1.200 presentaciones llegaba con 1.000 y a la Caja le
 * faltaban productos. Se pide de a `pageSize` con `.range()` hasta recibir una página incompleta.
 *
 * La consulta TIENE que venir ordenada por algo que no se repita (terminá el orden con la clave):
 * si no, dos páginas pueden traer la misma fila y saltear otra.
 *
 *   const rows = await fetchAllPages((from, to) =>
 *     sb.from("products").select("id, name").order("name").order("id").range(from, to));
 */
export const PAGE_SIZE = 1000;

type PageResult<T> = { data: T[] | null; error: { message: string } | null };

export async function fetchAllPages<T>(
  page: (from: number, to: number) => PromiseLike<PageResult<T>>,
  pageSize: number = PAGE_SIZE
): Promise<T[]> {
  const rows: T[] = [];
  for (;;) {
    const { data, error } = await page(rows.length, rows.length + pageSize - 1);
    if (error) throw new Error(error.message);
    const received = data ?? [];
    rows.push(...received);
    if (received.length < pageSize) return rows;
  }
}
