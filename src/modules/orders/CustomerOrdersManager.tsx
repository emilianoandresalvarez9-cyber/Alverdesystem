import { type FormEvent, useCallback, useEffect, useState } from "react";
import { ActionsMenu, Badge, Button, EmptyState, Message, SubTabs, TextField, useCompact, type BadgeTone, type MenuAction } from "../../shared/ui";
import { formatDay } from "../../shared/format/date";
import { createOrder, loadOrders, updateOrder } from "./api";
import {
  buildOrder, filterOrders, isOpen, nextStatus, nextStatusAction, STATUS_LABEL,
  type CustomerOrder, type OrderFilter, type OrderStatus
} from "./customerOrders";

const STATUS_TONE: Record<OrderStatus, BadgeTone> = {
  pendiente: "aviso",
  avisado: "etiqueta",
  entregado: "exito",
  cancelado: "neutro"
};

/** Pedidos de clientes (encargos). Sólo administración: la base no se los muestra a empleados. */
export function CustomerOrdersManager() {
  const [orders, setOrders] = useState<CustomerOrder[] | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [filter, setFilter] = useState<OrderFilter>("abiertos");
  const [search, setSearch] = useState("");
  const compact = useCompact();

  const refresh = useCallback(async () => {
    try {
      setOrders(await loadOrders());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const changeStatus = async (order: CustomerOrder, status: OrderStatus) => {
    setBusyId(order.id);
    setError("");
    setSaved("");
    try {
      await updateOrder(order.id, { status });
      setSaved(`${order.customer_name}: ${STATUS_LABEL[status].toLowerCase()}.`);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
    setBusyId(null);
  };

  const visible = orders ? filterOrders(orders, filter, search) : [];
  const openCount = orders?.filter((o) => isOpen(o.status)).length ?? 0;

  const actions = (order: CustomerOrder) => {
    const next = nextStatus(order.status);
    const more: MenuAction[] = isOpen(order.status)
      ? [{ label: "Cancelar pedido", icon: "cancel", onSelect: () => void changeStatus(order, "cancelado") }]
      : [{ label: "Volver a pendiente", icon: "refresh", onSelect: () => void changeStatus(order, "pendiente") }];
    return (
      <div className="fila fila--s pedidos__acciones">
        {next && (
          <Button variant="secundario" size="compacto" icon="check" loading={busyId === order.id}
            aria-label={`${nextStatusAction(order.status)}: ${order.customer_name}`}
            onClick={() => void changeStatus(order, next)}>
            {nextStatusAction(order.status)}
          </Button>
        )}
        <ActionsMenu label={`Más acciones para el pedido de ${order.customer_name}`} actions={more} />
      </div>
    );
  };

  return (
    <>
      <NewOrderForm onCreated={async (name) => { setSaved(`Se anotó el pedido de ${name}.`); setError(""); await refresh(); }} />

      {error && <Message tone="error">{error}</Message>}
      {saved && <Message tone="exito">{saved}</Message>}

      <div className={compact ? "pila pila--s" : "fila fila--m"}>
        <SubTabs label="Qué pedidos mostrar" value={filter} onChange={setFilter}
          tabs={[{ value: "abiertos", label: `Por resolver (${openCount})` }, { value: "todos", label: "Todos" }]} />
        <TextField className="crece" type="search" label="Buscar pedido" hideLabel icon="search"
          placeholder="Cliente, teléfono o producto" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      {!orders ? (
        !error && <div className="carta pila pila--s" aria-busy="true" aria-label="Cargando pedidos…"><span className="esqueleto" /><span className="esqueleto" /></div>
      ) : visible.length === 0 ? (
        <EmptyState title={search ? "Ningún pedido coincide" : filter === "abiertos" ? "No hay pedidos por resolver" : "Todavía no hay pedidos"} icon={search ? "search" : "inbox"}>
          {search ? "Probá con otra parte del nombre o del producto." : "Cuando un cliente pida algo que no hay, anotalo con el formulario de arriba."}
        </EmptyState>
      ) : compact ? (
        <ul className="lista" aria-label="Pedidos de clientes">
          {visible.map((order) => (
            <li key={order.id} className="pedidos__item">
              <div className="lista__principal">
                <span className="lista__titulo">{order.customer_name} · {order.requested}</span>
                <span className="lista__meta">
                  {[formatDay(order.created_at), order.phone, order.note].filter(Boolean).join(" · ")}
                </span>
                <Badge tone={STATUS_TONE[order.status]}>{STATUS_LABEL[order.status]}</Badge>
              </div>
              {actions(order)}
            </li>
          ))}
        </ul>
      ) : (
        <section className="carta carta--sin-relleno" aria-label="Pedidos de clientes">
          <div className="tabla-marco">
            <table className="tabla tabla--compacta">
              <thead>
                <tr>
                  <th>Fecha</th><th>Cliente</th><th>Teléfono</th><th>Pide</th><th>Estado</th>
                  <th className="acciones"><span className="sr">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {visible.map((order) => (
                  <tr key={order.id}>
                    <td className="cifra">{formatDay(order.created_at)}</td>
                    <td className="fuerte">{order.customer_name}</td>
                    <td className={order.phone ? "cifra" : "apagada"}>{order.phone || "—"}</td>
                    <td>
                      <div className="pila pedidos__pide">
                        <span>{order.requested}</span>
                        {order.note && <span className="meta">{order.note}</span>}
                      </div>
                    </td>
                    <td><Badge tone={STATUS_TONE[order.status]}>{STATUS_LABEL[order.status]}</Badge></td>
                    <td className="acciones">{actions(order)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}

function NewOrderForm({ onCreated }: { onCreated: (name: string) => Promise<void> }) {
  const [customerName, setCustomerName] = useState("");
  const [phone, setPhone] = useState("");
  const [requested, setRequested] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const built = buildOrder({ customerName, phone, requested, note });
    if ("error" in built) { setError(built.error); return; }
    setBusy(true);
    setError("");
    try {
      await createOrder(built.payload);
      setCustomerName(""); setPhone(""); setRequested(""); setNote("");
      await onCreated(built.payload.customer_name);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
    setBusy(false);
  };

  return (
    <form className="carta pila" onSubmit={submit} aria-labelledby="pedido-form">
      <h3 className="titulo-seccion" id="pedido-form">Nuevo pedido</h3>
      <div className="form-fila">
        <TextField label="Cliente" required maxLength={120} value={customerName} onChange={(e) => setCustomerName(e.target.value)} />
        <TextField label="Teléfono (opcional)" icon="call" inputMode="tel" maxLength={40} placeholder="11 1234-5678" value={phone} onChange={(e) => setPhone(e.target.value)} />
      </div>
      <div className="form-fila">
        <TextField label="Qué pide" required maxLength={300} placeholder="Tierra abonada, 5 kg" value={requested} onChange={(e) => setRequested(e.target.value)} />
        <TextField label="Nota (opcional)" maxLength={500} placeholder="Avisarle por WhatsApp" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <div className="fila">
        <Button type="submit" icon="add" loading={busy} disabled={!customerName.trim() || !requested.trim()}>Anotar pedido</Button>
      </div>
      {error && <Message tone="error">{error}</Message>}
    </form>
  );
}
