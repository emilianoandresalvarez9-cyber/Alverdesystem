/**
 * Efectivo inicial del turno, tal como lo escribe quien abre la caja.
 * El campo arranca vacío: con un «0» ya escrito, tocar a la izquierda del número
 * y tipear 10000 dejaba 100000 y el turno abría con diez veces el efectivo real.
 * Vacío es caja en cero; null es un importe que no se puede usar.
 */
export function parseOpeningCash(text: string): number | null {
  const clean = text.trim().replace(",", ".");
  if (clean === "") return 0;
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  return Number(clean);
}
