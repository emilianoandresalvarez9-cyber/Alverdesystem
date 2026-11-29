import { useState } from "react";
import { Button, GlassCard, Message, SubTabs } from "../../shared/ui";
import { getSupabase } from "../../shared/supabase/client";
import { generateInternalEan13 } from "./ean13";
import { needsInternalCode } from "./internalCodes";
import { CounterBulkSheet } from "./CounterBulkSheet";
import { BarcodeScannerTester } from "./BarcodeScannerTester";
import type { BarcodeScanLookup } from "./types";
import { fetchAllPages } from "../../shared/supabase/paging";

export function BarcodeDashboard() {
  const [activeTab, setActiveTab] = useState<"sheet" | "tester" | "generator">("sheet");
  const [lookupResult, setLookupResult] = useState<BarcodeScanLookup | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "success" | "error"; message: string } | null>(null);

  // Simulador de búsqueda cuando el Nictom LCB3100 dispara un escaneo
  const handleScan = async (scannedCode: string) => {
    setFeedback(null);
    try {
      const sb = getSupabase();
    
    // 1. Buscar en presentaciones internas
    const { data: presData, error: presentationError } = await sb
      .from("product_presentations")
      .select("id, name, base_quantity, internal_barcode, sale_price, sold_by_weight, product:products(id, name, base_unit, active)")
      .eq("internal_barcode", scannedCode)
      .maybeSingle();

    if (presentationError) throw presentationError;

    if (presData && presData.product) {
      type ProductRelation = { id: string; name: string; base_unit: string; active: boolean };
      const rawProd = presData.product as unknown as ProductRelation | ProductRelation[];
      const prod = Array.isArray(rawProd) ? rawProd[0] : rawProd;
      if (!prod) return;
      // E-07: granel es la presentación de Balanza (se pesa), no cualquier producto en gramos: una
      // bolsa de 500 g también tiene unidad base gramo y no se pesa.
      const isBulk = Boolean(presData.sold_by_weight);
      setLookupResult({
        found: true,
        barcode: scannedCode,
        isBulk,
        product: {
          id: prod.id,
          name: prod.name,
          baseUnit: prod.base_unit
        },
        presentation: {
          id: presData.id,
          name: presData.name,
          baseQuantity: presData.base_quantity,
          internalBarcode: presData.internal_barcode,
          salePrice: presData.sale_price
        }
      });

      // Flujo RF-22: si es granel, simulamos pedir peso
      if (isBulk) {
        setFeedback({ kind: "success", message: `${prod.name} se vende por peso: en la caja se pesa en la balanza.` });
      }
      return;
    }

    // 2. Si no, buscar en manufacturer_barcode
    const { data: prodData, error: productError } = await sb
      .from("products")
      .select("id, name, base_unit, active")
      .eq("manufacturer_barcode", scannedCode)
      .maybeSingle();

    if (productError) throw productError;

    if (prodData) {
      setLookupResult({
        found: true,
        barcode: scannedCode,
        isBulk: prodData.base_unit === "gram",
        product: {
          id: prodData.id,
          name: prodData.name,
          baseUnit: prodData.base_unit
        }
      });
      return;
    }

    // No encontrado
    setLookupResult({ found: false, barcode: scannedCode, isBulk: false });
    } catch (error) {
      setLookupResult({ found: false, barcode: scannedCode, isBulk: false });
      setFeedback({ kind: "error", message: error instanceof Error ? `No se pudo consultar el código: ${error.message}` : "No se pudo consultar el código." });
    }
  };

  // Generador batch de códigos faltantes
  const handleGenerateMissing = async () => {
    setIsGenerating(true);
    setFeedback(null);
    let successCount = 0;
    try {
      const sb = getSupabase();
    
    // Presentaciones sin código interno; needsInternalCode decide cuáles lo necesitan (RF-20).
    // Todas las páginas: con más de 1000 sin código (los envasados con código de fabricante nunca
    // lo necesitan y quedan siempre en la lista) la primera página podía no traer ninguno pendiente.
    const data = await fetchAllPages((from, to) => sb
      .from("product_presentations")
      .select("id, active, internal_barcode, product:products!inner(base_unit, manufacturer_barcode, active)")
      .is("internal_barcode", null)
      .order("id")
      .range(from, to));

    const pending = data.filter((row) => needsInternalCode({
      ...row,
      product: Array.isArray(row.product) ? (row.product[0] ?? null) : row.product
    }));
    if (pending.length === 0) {
      setFeedback({ kind: "success", message: "No hay presentaciones pendientes de código interno." });
      return;
    }

    for (const row of pending) {
      // 1. Obtenemos el ID único de la secuencia en la base de datos
      const { data: seq, error: seqError } = await sb.rpc("get_next_internal_code_seq");
      if (seqError) {
        throw new Error(`No se pudo obtener la secuencia para el código interno: ${seqError.message}`);
      }

      // 2. Generamos el EAN-13 interno usando el prefijo 20
      const newBarcode = generateInternalEan13(seq, 20);

      // 3. Guardamos el código sólo si sigue sin tener uno (otra pantalla pudo asignarlo mientras tanto)
      const { data: updated, error: updateError } = await sb
        .from("product_presentations")
        .update({ internal_barcode: newBarcode })
        .eq("id", row.id)
        .is("internal_barcode", null)
        .select("id");

      if (updateError) {
        throw new Error(`No se pudo guardar el código para el producto ${row.id}: ${updateError.message}`);
      }

      if (updated && updated.length > 0) successCount++;
    }
    
      setFeedback({ kind: "success", message: `Se generaron ${successCount} código${successCount === 1 ? "" : "s"} nuevo${successCount === 1 ? "" : "s"}.` });
    } catch (error) {
      const message = error instanceof Error ? error.message : "No se pudieron generar los códigos.";
      setFeedback({
        kind: "error",
        message: successCount > 0 ? `Se generaron ${successCount} códigos antes del error. ${message}` : message
      });
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <>
      <SubTabs label="Códigos y planilla" value={activeTab} onChange={setActiveTab}
        tabs={[{ value: "sheet", label: "Planilla de mostrador" }, { value: "tester", label: "Probar lector" }, { value: "generator", label: "Códigos internos" }]} />

      {feedback && <Message tone={feedback.kind === "error" ? "error" : "exito"}>{feedback.message}</Message>}

      {activeTab === "sheet" && (
        <GlassCard>
          <CounterBulkSheet />
        </GlassCard>
      )}

      {activeTab === "tester" && (
        <BarcodeScannerTester onScan={handleScan} lastLookupResult={lookupResult} />
      )}

      {activeTab === "generator" && (
        <GlassCard as="section" className="pila" aria-labelledby="codigos-internos">
          <div className="pila pila--s">
            <h3 className="titulo-seccion" id="codigos-internos">Códigos internos</h3>
            <p className="cuerpo-s suave">
              Lo que se vende a granel o se elabora acá necesita un código de barras propio. Se generan en el rango
              reservado para uso interno (empiezan con 20), así el lector no los confunde con los de fábrica.
            </p>
          </div>
          <div className="fila">
            <Button icon="barcode" onClick={() => void handleGenerateMissing()} loading={isGenerating}>
              {isGenerating ? "Generando…" : "Generar los códigos que faltan"}
            </Button>
          </div>
        </GlassCard>
      )}
    </>
  );
}
