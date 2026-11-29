const busyChecks = new Set<() => boolean>();

/**
 * Una pantalla que no se puede recargar de golpe (la caja con productos en el ticket) lo avisa
 * acá. Al publicarse una versión nueva, la recarga espera a que el ticket quede vacío: antes la
 * caja se recargaba sola en medio de una venta y el ticket se perdía. Devuelve cómo quitarlo.
 */
export function deferReloadWhile(isBusy: () => boolean): () => void {
  busyChecks.add(isBusy);
  return () => busyChecks.delete(isBusy);
}

export function reloadWhenIdle(reload: () => void = () => window.location.reload(), retryMs = 5000): void {
  if ([...busyChecks].some((busy) => busy())) {
    setTimeout(() => reloadWhenIdle(reload, retryMs), retryMs);
    return;
  }
  reload();
}
