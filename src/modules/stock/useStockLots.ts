import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import { useCurrentProfile } from "../../shared/auth/AuthGate";
import { useBranch } from "../../shared/branch/BranchContext";
import { getSupabase } from "../../shared/supabase/client";
import { loadStockLotsSnapshot, pendingOperations, saveStockLotsSnapshot, subscribeToQueueChanges } from "../../shared/offline/queue";
import { getDaysUntilExpiry, evaluateExpiryStatus } from "./expiry";
import { queueStockOperation, withPendingStockOperations } from "./offlineStock";
import type { StockLot, StockLotFilters, LotExpiryStatus } from "./types";
import { fetchAllPages } from "../../shared/supabase/paging";

interface EmployeeStockLotRow {
  id: string;
  presentation_id: string;
  supplier_id: string | null;
  initial_quantity: number;
  current_quantity: number;
  received_at: string;
  manufacturer_expiry_date: string | null;
  opened_at: string | null;
  portioned_at: string | null;
  status: "open" | "closed";
  effective_expiry_date: string | null;
  product_id: string;
  product_name: string;
  base_unit: string;
  open_shelf_life_days: number | null;
  presentation_name: string;
  base_quantity: number;
  sold_by_weight: boolean;
  supplier_name: string | null;
  created_at: string;
  branch_id: string;
  branch_name: string;
}

const DEFAULT_FILTERS: StockLotFilters = {
  search: "",
  status: "open",
  expiryStatus: "all",
  sortBy: "effective_expiry",
};

export function useStockLots() {
  const profile = useCurrentProfile();
  // RF-65/66: el empleado ya recibe solo su sucursal desde la vista; la administradora filtra por la elegida.
  const { filterId } = useBranch();
  const [lots, setLots] = useState<StockLot[]>([]);
  const [loading, setLoading] = useState(true);
  const hasLoadedLots = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFiltersState] = useState<StockLotFilters>(DEFAULT_FILTERS);

  const setFilters = useCallback((partial: Partial<StockLotFilters>) => {
    setFiltersState((prev) => ({ ...prev, ...partial }));
  }, []);

  const fetchLots = useCallback(async () => {
    if (!hasLoadedLots.current) setLoading(true);
    setError(null);

    if (!navigator.onLine) {
      try {
        const [snapshot, pending] = await Promise.all([loadStockLotsSnapshot(), pendingOperations()]);
        if (snapshot) {
          setLots(withPendingStockOperations(snapshot.rows as StockLot[], pending));
          setError("Sin conexión: se muestran los últimos lotes guardados y las operaciones pendientes de este dispositivo.");
        } else {
          setError("Sin conexión y todavía no hay lotes guardados en este dispositivo.");
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "No se pudieron leer los lotes guardados en este dispositivo.");
      } finally {
        hasLoadedLots.current = true;
        setLoading(false);
      }
      return;
    }

    try {
      const supabase = getSupabase();
      // C-01: con más de 1000 lotes (cuentan los cerrados) la lista llegaba cortada.
      const data = await fetchAllPages((from, to) => supabase
        .from("employee_stock_lots")
        .select(`
          id, presentation_id, supplier_id, initial_quantity, current_quantity,
          received_at, manufacturer_expiry_date, opened_at, portioned_at, status,
          effective_expiry_date, product_id, product_name, base_unit,
          open_shelf_life_days, presentation_name, base_quantity, sold_by_weight,
          supplier_name, created_at, branch_id, branch_name
        `)
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to));

      const normalized: StockLot[] = (data as unknown as EmployeeStockLotRow[]).map((row) => {
        const days = getDaysUntilExpiry(row.effective_expiry_date);
        const status = evaluateExpiryStatus(days);

        return {
          id: row.id,
          presentation_id: row.presentation_id,
          supplier_id: row.supplier_id,
          initial_quantity: row.initial_quantity,
          current_quantity: row.current_quantity,
          received_at: row.received_at,
          manufacturer_expiry_date: row.manufacturer_expiry_date,
          opened_at: row.opened_at,
          portioned_at: row.portioned_at,
          status: row.status,
          created_at: row.created_at,

          product_id: row.product_id,
          product_name: row.product_name,
          presentation_name: row.presentation_name,
          base_unit: row.base_unit,
          base_quantity: row.base_quantity,
          sold_by_weight: row.sold_by_weight,
          open_shelf_life_days: row.open_shelf_life_days,
          supplier_name: row.supplier_name,
          branch_id: row.branch_id,
          branch_name: row.branch_name,

          effective_expiry_date: row.effective_expiry_date,
          days_until_expiry: days,
          expiry_status: status,
        };
      });

      await saveStockLotsSnapshot(normalized);
      const pending = await pendingOperations();
      setLots(withPendingStockOperations(normalized, pending));
    } catch (e) {
      const snapshot = await loadStockLotsSnapshot();
      if (snapshot) {
        const pending = await pendingOperations();
        setLots(withPendingStockOperations(snapshot.rows as StockLot[], pending));
        setError("Sin conexión: se muestran los últimos lotes guardados y las operaciones pendientes de este dispositivo.");
      } else {
        setError(e instanceof Error ? e.message : "Error al cargar los lotes.");
      }
    } finally {
      hasLoadedLots.current = true;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchLots();
  }, [fetchLots]);

  useEffect(() => subscribeToQueueChanges(() => { void fetchLots(); }), [fetchLots]);

  // RF-12 por sucursal: la bolsa abierta que cuenta es la de la misma sucursal del lote.
  const hasActiveOpenBag = useCallback((productId: string, branchId: string | null = null) => {
    return lots.some(
      (l) => l.product_id === productId && l.sold_by_weight && l.status === "open" && l.opened_at !== null && l.current_quantity > 0
        && (branchId === null || l.branch_id === null || l.branch_id === branchId)
    );
  }, [lots]);

  // RF-08 / RF-11: Abrir lote (registra opened_at)
  const markLotOpened = async (lotId: string) => {
    try {
      await queueStockOperation({ action: "open_lot", lotId }, profile.id);
      await fetchLots();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Error al abrir el lote.";
      setError(msg.includes("Regla de oro") ? msg : `No se pudo abrir el lote: ${msg}`);
    }
  };

  // Filtrado y ordenamiento de lotes (RF-10)
  const visibleLots = useMemo(() => {
    let result = filterId ? lots.filter((l) => l.branch_id === filterId || l.branch_id === null) : [...lots];

    // Filtro por estado del lote (abierto / cerrado)
    if (filters.status !== "all") {
      result = result.filter((l) => (isActiveLot(l) ? "open" : "closed") === filters.status);
    }

    // Filtro por semáforo de vencimiento
    if (filters.expiryStatus !== "all") {
      result = result.filter((l) => l.expiry_status === filters.expiryStatus);
    }

    // Filtro por texto
    const search = filters.search.toLowerCase().trim();
    if (search) {
      result = result.filter(
        (l) =>
          l.product_name.toLowerCase().includes(search) ||
          l.presentation_name.toLowerCase().includes(search) ||
          (l.supplier_name && l.supplier_name.toLowerCase().includes(search))
      );
    }

    // Ordenamiento
    result.sort((a, b) => {
      if (filters.sortBy === "effective_expiry") {
        if (a.effective_expiry_date && b.effective_expiry_date) {
          return a.effective_expiry_date.localeCompare(b.effective_expiry_date);
        }
        if (a.effective_expiry_date) return -1;
        if (b.effective_expiry_date) return 1;
        return a.received_at.localeCompare(b.received_at);
      }

      if (filters.sortBy === "received_at") {
        return b.received_at.localeCompare(a.received_at); // Más recientes primero
      }

      return a.product_name.localeCompare(b.product_name);
    });

    return result;
  }, [lots, filters, filterId]);

  // Contadores resumen para KPI cards
  const stats = useMemo(() => {
    const openLots = lots.filter((l) => isActiveLot(l) && (!filterId || l.branch_id === filterId || l.branch_id === null));
    let expired = 0;
    let critical = 0;
    let warning = 0;
    let good = 0;

    for (const lot of openLots) {
      if (lot.expiry_status === "expired") expired++;
      else if (lot.expiry_status === "critical") critical++;
      else if (lot.expiry_status === "warning") warning++;
      else if (lot.expiry_status === "good") good++;
    }

    return {
      totalOpen: openLots.length,
      expired,
      critical,
      warning,
      good,
    };
  }, [lots, filterId]);

  return {
    lots: visibleLots,
    allLotsCount: lots.length,
    loading,
    error,
    filters,
    setFilters,
    stats,
    refreshLots: fetchLots,
    markLotOpened,
    hasActiveOpenBag,
  };
}

/**
 * Un lote vendido hasta 0 sigue con status «open» (la venta sólo descuenta): contaba en
 * «Lotes abiertos» y «Vencidos» para siempre y llenaba «Solo abiertos». Agotado cuenta como
 * cerrado; con stock negativo (faltante) sigue a la vista para poder ajustarlo.
 */
export function isActiveLot(lot: Pick<StockLot, "status" | "current_quantity">): boolean {
  return lot.status === "open" && Number(lot.current_quantity) !== 0;
}
