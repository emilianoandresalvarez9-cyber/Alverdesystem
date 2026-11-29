import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { enqueueOperation, markOperationFailed, markOperationSynced, resetOfflineStorageForTests } from "../../shared/offline/queue";
import { watchStockOperationSync } from "./offlineStock";

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

describe("aviso de una operación de stock encolada", () => {
  afterEach(async () => { await resetOfflineStorageForTests(); });

  it("si la base la rechaza para siempre, avisa el motivo en vez de quedar «pendiente»", async () => {
    const op = await enqueueOperation({ kind: "stock_adjustment", payload: { lotId: "l1" } });
    const seen: string[] = [];
    const stop = watchStockOperationSync(op.localId, () => seen.push("ok"), (reason) => seen.push(reason));
    await settle();
    await markOperationFailed(op.localId, "No se puede ajustar un lote cerrado.", "22023", false);
    await settle();
    stop();
    expect(seen).toEqual(["No se puede ajustar un lote cerrado."]);
  });

  it("un error que se reintenta no cuenta como rechazo; al enviarse avisa que se guardó", async () => {
    const op = await enqueueOperation({ kind: "stock_adjustment", payload: { lotId: "l1" } });
    const seen: string[] = [];
    const stop = watchStockOperationSync(op.localId, () => seen.push("ok"), (reason) => seen.push(reason));
    await markOperationFailed(op.localId, "Failed to fetch", undefined, true);
    await settle();
    await markOperationSynced(op.localId);
    await settle();
    stop();
    expect(seen).toEqual(["ok"]);
  });
});
