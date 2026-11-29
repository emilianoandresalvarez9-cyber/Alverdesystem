import { formatAmount } from "./format";

/**
 * El aviso de stock negativo llega de la base con la cantidad en tres decimales
 * («faltaron 1.000 unidades»), que en pesos argentinos se lee como mil. Acá se reescribe
 * con la cantidad como la muestra el resto de Stock. Un texto que no se reconoce pasa igual.
 */
export function stockWarningText(message: string): string {
  const match = /^Stock negativo: faltaron (\d+(?:\.\d+)?) unidades de la presentación\.$/.exec(message.trim());
  if (!match) return message;
  const missing = Number(match[1]);
  if (!Number.isFinite(missing)) return message;
  return missing === 1
    ? "Stock negativo: faltó 1 unidad de la presentación."
    : `Stock negativo: faltaron ${formatAmount(missing)} unidades de la presentación.`;
}
