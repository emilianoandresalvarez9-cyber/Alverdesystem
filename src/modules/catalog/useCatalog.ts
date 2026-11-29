import { useState, useEffect, useCallback } from "react";
import { getSupabase } from "../../shared/supabase/client";
import { loadErrorMessage } from "../../shared/supabase/loadError";
import { loadCatalogSnapshot, saveCatalogSnapshot } from "../../shared/offline/queue";
import type { CatalogProduct, Brand, Category, Label, CatalogFilters } from "./types";
import { parseBranchPrices } from "./branchPricing";
import { fetchAllPages } from "../../shared/supabase/paging";

export interface UseCatalogReturn {
  products: CatalogProduct[];
  brands: Brand[];
  categories: Category[];
  labels: Label[];
  filters: CatalogFilters;
  setFilters: (f: Partial<CatalogFilters>) => void;
  isOffline: boolean;
  isLoading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

const EMPTY_FILTERS: CatalogFilters = { search: "", brandId: "", categoryId: "", labelId: "" };

export function useCatalog(): UseCatalogReturn {
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [labels, setLabels] = useState<Label[]>([]);
  const [filters, setFiltersState] = useState<CatalogFilters>(EMPTY_FILTERS);
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const setFilters = useCallback((partial: Partial<CatalogFilters>) => {
    setFiltersState(prev => ({ ...prev, ...partial }));
  }, []);

  const fetchFromSupabase = useCallback(async () => {
    const sb = getSupabase();

    // C-01: una fila por presentación; con más de 1000 la lista llegaba cortada.
    const [catalogRows, brandsRes, categoriesRes, labelsRes] = await Promise.all([
      fetchAllPages((from, to) =>
        sb.from("employee_catalog").select("*").order("product_name").order("presentation_id").range(from, to)),
      sb.from("brands").select("id, name, archived_at").is("archived_at", null).order("name"),
      sb.from("categories").select("id, name, parent_id, archived_at").is("archived_at", null).order("name"),
      sb.from("labels").select("id, name, archived_at").is("archived_at", null).order("name"),
    ]);


    const productMap = new Map<string, CatalogProduct>();

    for (const row of catalogRows) {
      // La vista declara todas sus columnas opcionales; sin producto o presentación no hay fila útil.
      if (!row.product_id || !row.presentation_id) continue;
      if (!productMap.has(row.product_id)) {
        productMap.set(row.product_id, {
          id: row.product_id,
          name: row.product_name ?? "",
          manufacturer_barcode: row.manufacturer_barcode,
          base_unit: row.base_unit ?? "unit",
          open_shelf_life_days: row.open_shelf_life_days,
          label_text: row.label_text,
          active: true, // filtered by view
          brand: row.brand_id ? { id: row.brand_id, name: row.brand_name ?? "", archived_at: null } : null,
          category: row.category_id ? { id: row.category_id, name: row.category_name ?? "", parent_id: null, archived_at: null } : null,
          labels: Array.isArray(row.labels) ? (row.labels as unknown as Label[]) : [],
          presentations: []
        });
      }

      productMap.get(row.product_id)!.presentations.push({
        id: row.presentation_id,
        name: row.presentation_name ?? "",
        base_quantity: Number(row.base_quantity ?? 0),
        internal_barcode: row.internal_barcode,
        sale_price: Number(row.sale_price),
        branch_prices: parseBranchPrices(row.branch_prices),
        sold_by_weight: Boolean(row.sold_by_weight),
        active: true
      });
    }

    // D-04: los productos sirven igual; si fallan las listas de filtros se avisa en vez de mostrar
    // los filtros vacíos como si no hubiera marcas, rubros ni etiquetas.
    return {
      filtersError: loadErrorMessage("los filtros de marca, rubro y etiqueta", brandsRes, categoriesRes, labelsRes),
      products: Array.from(productMap.values()),
      brands: (brandsRes.data ?? []) as Brand[],
      categories: (categoriesRes.data ?? []) as Category[],
      labels: (labelsRes.data ?? []) as Label[],
    };
  }, []);

  const refresh = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await fetchFromSupabase();
      setProducts(data.products);
      setBrands(data.brands);
      setCategories(data.categories);
      setLabels(data.labels);
      setError(data.filtersError);
      // Persistir snapshot offline (rows: unknown[])
      await saveCatalogSnapshot(data.products);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Error al cargar el catálogo";
      setError(msg);
      // Intentar cargar desde caché offline
      const snap = await loadCatalogSnapshot();
      if (snap && snap.rows) {
        setProducts(snap.rows as unknown as CatalogProduct[]);
        setIsOffline(true);
      }
    } finally {
      setIsLoading(false);
    }
  }, [fetchFromSupabase]);

  useEffect(() => {
    const onOnline = () => { setIsOffline(false); refresh(); };
    const onOffline = () => setIsOffline(true);
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        setIsOffline(false);
        void refresh();
      }
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [refresh]);

  useEffect(() => { refresh(); }, [refresh]);

  return { products, brands, categories, labels, filters, setFilters, isOffline, isLoading, error, refresh };
}

// Filtrado client-side (RF-04): busqueda + marca + rubro + etiqueta, combinables
export function filterProducts(products: CatalogProduct[], filters: CatalogFilters): CatalogProduct[] {
  const search = filters.search.toLowerCase().trim();
  return products.filter(p => {
    if (search && !p.name.toLowerCase().includes(search) &&
        !p.brand?.name.toLowerCase().includes(search) &&
        !p.manufacturer_barcode?.includes(search) &&
        !p.presentations.some(pr => pr.internal_barcode?.includes(search))) return false;
    if (filters.brandId && p.brand?.id !== filters.brandId) return false;
    if (filters.categoryId && p.category?.id !== filters.categoryId) return false;
    if (filters.labelId && !p.labels.some(l => l.id === filters.labelId)) return false;
    return true;
  });
}
