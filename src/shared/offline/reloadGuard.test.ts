import { afterEach, describe, expect, it, vi } from "vitest";
import { deferReloadWhile, reloadWhenIdle } from "./reloadGuard";

describe("recarga por versión nueva", () => {
  afterEach(() => { vi.useRealTimers(); });

  it("espera a que la caja quede sin productos en el ticket", () => {
    vi.useFakeTimers();
    let busy = true;
    const stop = deferReloadWhile(() => busy);
    const reload = vi.fn();
    reloadWhenIdle(reload, 1000);
    vi.advanceTimersByTime(3000);
    expect(reload).not.toHaveBeenCalled();
    busy = false;
    vi.advanceTimersByTime(1000);
    expect(reload).toHaveBeenCalledTimes(1);
    stop();
  });

  it("sin pantallas ocupadas recarga enseguida", () => {
    const reload = vi.fn();
    reloadWhenIdle(reload);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
