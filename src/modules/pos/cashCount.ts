import { parseOpeningCash } from "./openingCash";

/** Lo que escribió quien cierra: vacío es «no conté» (null); un importe mal escrito, undefined. */
export function parseCountedCash(text: string): number | null | undefined {
  if (text.trim() === "") return null;
  return parseOpeningCash(text) ?? undefined;
}

export type CashDifference = { kind: "coincide" | "sobra" | "falta"; amount: number };

/** Diferencia entre lo contado y lo esperado, redondeada a centavos para no avisar por decimales. */
export function cashDifference(expected: number, counted: number): CashDifference {
  const cents = Math.round((counted - expected) * 100);
  if (cents === 0) return { kind: "coincide", amount: 0 };
  return { kind: cents > 0 ? "sobra" : "falta", amount: Math.abs(cents) / 100 };
}
