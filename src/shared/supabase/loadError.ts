/**
 * D-04: varias pantallas cargaban listas con `const { data } = …` y, si la consulta fallaba,
 * mostraban la lista vacía como si no hubiera nada. Esto arma el aviso con el primer error.
 */
export type QueryResult = { error: { message: string } | null };

export function loadErrorMessage(what: string, ...results: readonly QueryResult[]): string | null {
  const failed = results.find((result) => result.error)?.error;
  return failed ? `No se pudieron cargar ${what}: ${failed.message}` : null;
}
