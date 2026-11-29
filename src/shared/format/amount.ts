/**
 * Importe tal como lo escribe una persona en Argentina: «1.500», «1.500,50», «1500,5» o «3150.00».
 * Un punto seguido de tres cifras es separador de miles; con una o dos cifras, decimales.
 * Antes, `Number("1.500")` daba 1,5 (un abono de $1.500 se guardaba como $1,50) y la balanza
 * borraba todo punto («3150.00» daba $315.000/kg). Devuelve null si no se entiende el número.
 */
export function parseAmount(text: string): number | null {
  const clean = text.trim().replace(/^\$\s*/, "").replace(/\s/g, "");
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(clean)) return Number(clean.replace(/\./g, "").replace(",", "."));
  if (/^\d+([.,]\d{1,2})?$/.test(clean)) return Number(clean.replace(",", "."));
  return null;
}
