import type { QueuedOperation } from "../../shared/offline/types";
import type { CreditMovementPayload, CustomerAccount } from "./types";

const toCents = (value: number) => Math.round(value * 100);

/** Efecto de un movimiento sobre la deuda (misma regla que credit_movement_delta en SQL). */
export function movementDelta(movement: Pick<CreditMovementPayload, "movementKind" | "amount" | "adjustmentSign">): number {
  if (movement.movementKind === "charge") return movement.amount;
  if (movement.movementKind === "payment") return -movement.amount;
  return movement.amount * (movement.adjustmentSign ?? -1);
}

/**
 * Deuda que este equipo registró y todavía no llegó a la nube: movimientos de fiado y ventas
 * fiadas en la cola. Se suma al saldo de la nube para que un abono sin conexión se vea al instante.
 */
export type PendingInfo = {
  deltas: Map<string, number>;
  newAccounts: CustomerAccount[];
};

/**
 * `since`: cuándo se bajó la copia de saldos que se usa. Lo que este equipo envió después no está
 * en esa copia: sin conexión, antes se perdía y el aviso de tope dejaba pasar ventas fiadas.
 * Lo que la base rechazó para siempre no cambia el saldo: no existe en la nube.
 */
export function pendingDeltas(operations: QueuedOperation[], since?: string | null): PendingInfo {
  const cents = new Map<string, number>();
  const add = (customerId: string, value: number) => cents.set(customerId, (cents.get(customerId) ?? 0) + toCents(value));
  const newAccounts: CustomerAccount[] = [];

  for (const operation of operations) {
    const notInCopy = !operation.syncedAt || (since ? operation.syncedAt > since : false);
    if (!notInCopy || operation.retryable === false) continue;
    if (operation.kind === "credit_movement") {
      const payload = operation.payload as unknown as CreditMovementPayload;
      if (payload.customerId) add(payload.customerId, movementDelta(payload));
    } else if (operation.kind === "sale") {
      const payload = operation.payload as { paymentMethod?: string; customerId?: string; totalAmount?: number };
      if (payload.paymentMethod === "credit" && payload.customerId) add(payload.customerId, Number(payload.totalAmount ?? 0));
    } else if (operation.kind === "customer") {
      const payload = operation.payload as { name?: string; phone?: string | null; creditLimit?: number | null };
      newAccounts.push({
        id: operation.localId,
        name: payload.name ?? "",
        phone: payload.phone || null,
        credit_limit: payload.creditLimit ?? null,
        balance: 0,
        active: true,
        last_movement_at: null
      });
    }
  }
  return {
    deltas: new Map([...cents].map(([id, value]) => [id, value / 100])),
    newAccounts
  };
}

export function withPending(accounts: CustomerAccount[], pending: PendingInfo): CustomerAccount[] {
  const combined = accounts.map((account) => {
    const extra = pending.deltas.get(account.id);
    return extra ? { ...account, balance: (toCents(account.balance) + toCents(extra)) / 100 } : account;
  });
  // Un alta que ya llegó a la nube (aunque la respuesta se haya perdido) no se muestra dos veces.
  const known = new Set(accounts.map((account) => account.id));
  return [...combined, ...pending.newAccounts.filter((account) => !known.has(account.id))];
}

/** RF-47: el tope lo define la dueña; el sistema solo avisa si una venta lo supera. */
export function exceedsLimit(account: CustomerAccount, extraCharge: number): boolean {
  if (account.credit_limit === null) return false;
  return toCents(account.balance) + toCents(extraCharge) > toCents(account.credit_limit);
}

/** RF-45: buscador por nombre o teléfono, sin distinguir tildes ni mayúsculas. */
export function filterAccounts(accounts: CustomerAccount[], text: string): CustomerAccount[] {
  const needle = normalize(text);
  const digits = text.replace(/\D/g, "");
  if (!needle) return accounts;
  return accounts.filter((account) =>
    normalize(account.name).includes(needle) || (digits.length >= 3 && (account.phone ?? "").replace(/\D/g, "").includes(digits))
  );
}

function normalize(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

/**
 * La nota de un movimiento, para leer. La base anota las anulaciones con el identificador
 * completo de la venta («Anulación de venta 1f195497-dfa3-…»): se muestra el código corto, el
 * mismo que figura en Reportes.
 */
export function movementNote(note: string | null, fromSale: boolean): string {
  if (!note) return fromSale ? "Venta" : "—";
  return note.replace(/\b([0-9a-f]{8})-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "$1");
}
