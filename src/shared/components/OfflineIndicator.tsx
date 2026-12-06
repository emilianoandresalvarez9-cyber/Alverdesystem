import { useEffect, useState } from "react";
import { pendingOperationStatus, subscribeToQueueChanges } from "../offline/queue";
import { synchronizePendingOperations } from "../offline/sync";
import { Icon, type IconName } from "../ui/Icon";

export type ConnectionStatus = {
  tone: "ok" | "pendiente" | "sin";
  icon: IconName;
  /** Escritorio: «Conectado · 2 operaciones pendientes». */
  long: string;
  /** Celular: «2 pendientes», «Sin conexión · 3». */
  short: string;
  detail?: string;
};

const pendingText = (n: number) => (n === 1 ? "1 operación pendiente" : `${n} operaciones pendientes`);

/**
 * RF-36: qué dice la cabecera sobre la conexión y la cola offline.
 * Sin conexión siempre muestra cuántas operaciones esperan, aunque sean cero:
 * quien atiende sabe que no hay nada en riesgo.
 */
export function connectionStatus(online: boolean, pending: number, rejected = 0, detail?: string): ConnectionStatus {
  if (!online) {
    const attention = rejected > 0 ? ` · ${rejected} requieren atención` : "";
    return { tone: "sin", icon: "cloud_off", long: `Sin conexión · ${pendingText(pending)}${attention}`, short: `Sin conexión · ${pending}`, ...(detail ? { detail } : {}) };
  }
  if (pending > 0 && rejected > 0) {
    return {
      tone: "pendiente",
      icon: "sync",
      long: `Conectado · ${pendingText(pending)} · ${rejected} ${rejected === 1 ? "requiere" : "requieren"} atención`,
      short: `${rejected} con error`,
      ...(detail ? { detail } : {})
    };
  }
  if (pending > 0) {
    return { tone: "pendiente", icon: "sync", long: `Conectado · ${pendingText(pending)}`, short: `${pending} pendiente${pending === 1 ? "" : "s"}` };
  }
  return { tone: "ok", icon: "cloud_done", long: "Conectado", short: "Conectado" };
}

export function OfflineIndicator() {
  // RF-36: visible en todo momento, en todas las páginas (lo monta AppShell).
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));
  const [queueStatus, setQueueStatus] = useState<{ total: number; rejected: number; lastError?: string }>({ total: 0, rejected: 0 });

  useEffect(() => {
    const updateNetwork = () => setOnline(navigator.onLine);
    const updatePending = () => void pendingOperationStatus().then(setQueueStatus);
    updatePending();

    addEventListener("online", updateNetwork);
    addEventListener("offline", updateNetwork);
    const unsubscribe = subscribeToQueueChanges(updatePending);
    return () => {
      removeEventListener("online", updateNetwork);
      removeEventListener("offline", updateNetwork);
      unsubscribe();
    };
  }, []);

  const [retrying, setRetrying] = useState(false);
  // Lo rechazado sólo se reintentaba al cerrar un turno: quien no cierra caja (stock, clientes)
  // no tenía cómo. Reintentar vuelve a enviar todo; lo que siga mal queda con su motivo.
  const retry = () => {
    setRetrying(true);
    void synchronizePendingOperations({ retryRejected: true }).catch(() => undefined).finally(() => setRetrying(false));
  };

  const status = connectionStatus(online, queueStatus.total, queueStatus.rejected, queueStatus.lastError);
  return (
    <p className={`conexion conexion--${status.tone}`} role="status" title={status.detail}>
      <Icon name={status.icon} />
      <span className="conexion__largo">{status.long}</span>
      {/* Una sola de las dos se ve (y se lee) según el ancho. */}
      <span className="conexion__corto">{status.short}</span>
      {online && queueStatus.rejected > 0 && (
        <button type="button" className="boton boton--fantasma boton--compacto" onClick={retry} disabled={retrying}
          title={status.detail ? `Último error: ${status.detail}` : undefined}>
          {retrying ? "Reintentando…" : "Reintentar"}
        </button>
      )}
    </p>
  );
}
