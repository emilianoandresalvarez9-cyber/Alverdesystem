import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";

const { rpc, auth } = vi.hoisted(() => ({ rpc: vi.fn(), auth: { signedIn: true } }));
vi.mock("../supabase/client", () => ({ getSupabase: () => ({
  rpc,
  auth: { getSession: async () => ({ data: { session: auth.signedIn ? { user: { id: "u" } } : null }, error: null }) }
}) }));

const { isPermanentSyncError, synchronizePendingOperations } = await import("./sync");
const { enqueueOperation, pendingOperations, resetOfflineStorageForTests } = await import("./queue");

describe("offline sync", () => {
  afterEach(async () => {
    vi.unstubAllGlobals();
    rpc.mockReset();
    auth.signedIn = true;
    await resetOfflineStorageForTests();
  });

  it("sin sesión no envía nada ni marca las ventas como rechazadas", async () => {
    vi.stubGlobal("navigator", { onLine: true });
    auth.signedIn = false;
    await enqueueOperation({ kind: "sale", payload: { shiftId: "shift-1" } });

    expect(await synchronizePendingOperations()).toEqual({ synchronized: 0, failed: 0, rejected: 0 });
    expect(rpc).not.toHaveBeenCalled();
    expect((await pendingOperations())[0]?.retryable).toBeUndefined();
  });

  it("classifies integrity, permission, and schema errors as permanent", () => {
    expect(isPermanentSyncError("23503")).toBe(true);
    expect(isPermanentSyncError("23505")).toBe(true);
    expect(isPermanentSyncError("42501")).toBe(true);
    expect(isPermanentSyncError("42P01")).toBe(true);
    expect(isPermanentSyncError("42703")).toBe(true);
  });

  it("classifies data exceptions (class 22, e.g. numeric overflow) and business rule rejections (P0001/P0002) as permanent", () => {
    expect(isPermanentSyncError("22003")).toBe(true);
    expect(isPermanentSyncError("22P02")).toBe(true);
    expect(isPermanentSyncError("P0001", "Regla de oro del granel")).toBe(true);
    expect(isPermanentSyncError("P0002", "Lote no encontrado.")).toBe(true);
  });

  it("keeps network, transient server errors, and missing-shift P0002 retryable", () => {
    expect(isPermanentSyncError(undefined)).toBe(false);
    expect(isPermanentSyncError("08006")).toBe(false);
    expect(isPermanentSyncError("57014")).toBe(false);
    expect(isPermanentSyncError("PGRST000")).toBe(false);
    expect(isPermanentSyncError("P0002", "El turno 123 todavía no existe en la nube; se reintentará.")).toBe(false);
  });

  it("keeps an FK-rejected sale and stops retrying it until an explicit retry", async () => {
    vi.stubGlobal("navigator", { onLine: true });
    const operation = await enqueueOperation({ kind: "sale", payload: { shiftId: "shift-1" } });
    rpc.mockResolvedValueOnce({ error: { code: "23503", message: "customer does not exist" } });

    const first = await synchronizePendingOperations();
    expect(first).toMatchObject({ synchronized: 0, failed: 1, rejected: 1 });
    expect((await pendingOperations())[0]).toMatchObject({
      localId: operation.localId,
      retryable: false,
      failureCode: "23503",
      failureMessage: "customer does not exist"
    });

    await synchronizePendingOperations();
    expect(rpc).toHaveBeenCalledTimes(1);

    rpc.mockResolvedValueOnce({ error: null });
    const retried = await synchronizePendingOperations({ retryRejected: true });
    expect(retried).toMatchObject({ synchronized: 1, failed: 0, rejected: 0 });
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(await pendingOperations()).toEqual([]);
  });

  /** La primera llamada a la nube queda esperando hasta `release()`; las demás responden enseguida. */
  function slowFirstCall() {
    let release = () => {};
    rpc.mockImplementationOnce(() => new Promise((resolve) => { release = () => resolve({ error: null }); }));
    rpc.mockResolvedValue({ error: null });
    return () => release();
  }

  it("RF-35: lo que se encola mientras otra sincronización está en curso se envía al terminar, sin esperar otro evento", async () => {
    vi.stubGlobal("navigator", { onLine: true });
    const release = slowFirstCall();
    await enqueueOperation({ kind: "sale", payload: { shiftId: "shift-1", n: 1 } });
    const running = synchronizePendingOperations();
    await vi.waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));

    // Se cobran dos ventas más mientras la primera todavía se está enviando.
    await enqueueOperation({ kind: "sale", payload: { shiftId: "shift-1", n: 2 } });
    const second = synchronizePendingOperations();
    await enqueueOperation({ kind: "sale", payload: { shiftId: "shift-1", n: 3 } });
    const third = synchronizePendingOperations();

    release();
    expect(await running).toMatchObject({ synchronized: 1, failed: 0 });
    expect(await second).toMatchObject({ synchronized: 2, failed: 0 });
    expect(await third).toMatchObject({ synchronized: 2, failed: 0 });
    expect(rpc).toHaveBeenCalledTimes(3);
    expect(await pendingOperations()).toEqual([]);
  });

  it("un reintento explícito de rechazadas pedido durante una sincronización se hace al terminar (cierre de turno)", async () => {
    vi.stubGlobal("navigator", { onLine: true });
    const rejected = await enqueueOperation({ kind: "sale", payload: { shiftId: "shift-1" } });
    rpc.mockResolvedValueOnce({ error: { code: "23503", message: "customer does not exist" } });
    await synchronizePendingOperations();
    rpc.mockReset();

    const release = slowFirstCall();
    await enqueueOperation({ kind: "stock_movement", payload: { action: "quick_restock" } });
    const running = synchronizePendingOperations();
    await vi.waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));

    const closing = synchronizePendingOperations({ retryRejected: true });
    release();
    await running;
    expect(await closing).toMatchObject({ synchronized: 1, failed: 0, rejected: 0 });
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc.mock.calls[1]?.[1]).toMatchObject({ payload: { localId: rejected.localId } });
    expect(await pendingOperations()).toEqual([]);
  });
});
