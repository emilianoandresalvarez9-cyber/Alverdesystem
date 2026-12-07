import { type DragEvent, useCallback, useEffect, useMemo, useState } from "react";
import { getSupabase } from "../../shared/supabase/client";
import { fetchAllPages } from "../../shared/supabase/paging";
import { Button, Message } from "../../shared/ui";
import type { Product } from "../../shared/types";
import { photoUrl, removePhotos, uploadPhoto } from "./photoUpload";
import { PRODUCT_PHOTO_BUCKET, planBulkPhotos, type BulkProduct } from "./productPhotos";

const BUCKET = PRODUCT_PHOTO_BUCKET;

/** Sube la foto, la deja en el producto y borra la anterior. Devuelve la ruta nueva. */
async function setProductPhoto(product: { id: string; photo_path: string | null }, file: File): Promise<string> {
  const path = await uploadPhoto(BUCKET, product.id, file);
  const { error } = await getSupabase().from("products").update({ photo_path: path }).eq("id", product.id);
  if (error) {
    await removePhotos(BUCKET, [path]);
    throw new Error(`No se pudo guardar la foto: ${error.message}`);
  }
  if (product.photo_path) await removePhotos(BUCKET, [product.photo_path]);
  return path;
}

/** La foto de un producto, en su ficha: verla, cambiarla o quitarla. */
export function ProductPhotoCard({ product, onChanged }: { product: Product; onChanged: (photoPath: string | null) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [inputKey, setInputKey] = useState(0);
  const current = product.photo_path;

  const choose = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true); setError("");
    try { onChanged(await setProductPhoto(product, file)); }
    catch (err) { setError(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); setInputKey((k) => k + 1); }
  };

  const remove = async () => {
    if (!current) return;
    setBusy(true); setError("");
    const { error: err } = await getSupabase().from("products").update({ photo_path: null }).eq("id", product.id);
    if (err) setError(err.message);
    else { await removePhotos(BUCKET, [current]); onChanged(null); }
    setBusy(false);
  };

  return (
    <section className="carta pila" aria-labelledby="foto-producto">
      <h3 className="titulo-seccion" id="foto-producto">Foto</h3>
      {error && <Message tone="error">{error}</Message>}
      <div className="foto-producto">
        {current
          ? <img className="foto-producto__imagen" src={photoUrl(BUCKET, current)} alt={`Foto de ${product.name}`} />
          : <span className="foto-producto__imagen foto-producto__imagen--sin">Sin foto</span>}
        <div className="pila pila--s">
          <p className="cuerpo-s suave">Se ve en la lista de precios del sitio. Conviene el envase de frente, con fondo blanco o transparente. Se achica sola antes de subirse.</p>
          <label className="boton boton--secundario foto-producto__elegir">
            {busy ? "Subiendo…" : current ? "Cambiar foto" : "Elegir foto"}
            <input key={inputKey} className="sr" type="file" accept="image/webp,image/png,image/jpeg" disabled={busy}
              onChange={(e) => void choose(e.target.files?.[0])} />
          </label>
          {current && <Button variant="fantasma" size="compacto" disabled={busy} onClick={() => void remove()}>Quitar foto</Button>}
        </div>
      </div>
    </section>
  );
}

type Result = { ok: number; failed: { name: string; message: string }[] };

/** Fotos en cantidad: cada archivo se llama como el código de barras del producto. */
export function ProductPhotosBulk({ onDone }: { onDone?: () => void }) {
  const [products, setProducts] = useState<BulkProduct[] | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);

  const load = useCallback(async () => {
    try {
      const rows = await fetchAllPages((from, to) => getSupabase().from("products")
        .select("id, name, manufacturer_barcode, photo_path").eq("active", true).order("name").range(from, to));
      setProducts(rows as BulkProduct[]);
    } catch (err) { setError(`No se pudieron cargar los productos: ${err instanceof Error ? err.message : String(err)}`); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const plan = useMemo(() => planBulkPhotos(files, products ?? []), [files, products]);
  const withPhoto = products?.filter((p) => p.photo_path).length ?? 0;

  // Se copia la lista ya: el input se vacía enseguida y la FileList queda vacía.
  const add = (list: FileList | null) => { const picked = list ? Array.from(list) : []; if (picked.length) { setFiles((prev) => [...prev, ...picked]); setResult(null); } };
  const drop = (e: DragEvent) => { e.preventDefault(); setDragging(false); add(e.dataTransfer.files); };

  const upload = async () => {
    const todo = plan.matched;
    setProgress({ done: 0, total: todo.length }); setResult(null); setError("");
    const failed: Result["failed"] = [];
    let ok = 0;
    // De a tres a la vez: rápido sin saturar la conexión del local.
    let next = 0;
    const worker = async () => {
      while (next < todo.length) {
        const item = todo[next++]!;
        try { await setProductPhoto(item.product, item.file); ok++; }
        catch (err) { failed.push({ name: item.file.name, message: err instanceof Error ? err.message : String(err) }); }
        setProgress((p) => p && { ...p, done: p.done + 1 });
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    setProgress(null); setFiles([]); setResult({ ok, failed });
    await load();
    onDone?.();
  };

  return (
    <section className="carta pila" aria-labelledby="fotos-cantidad">
      <h3 className="titulo-seccion" id="fotos-cantidad">Fotos en cantidad</h3>
      <p className="cuerpo-s suave">
        Nombrá cada foto con el código de barras del producto (por ejemplo <b>7791293043937.png</b>) y soltalas todas juntas acá.
        Cada una se asigna sola a su producto; si ya tenía foto, se reemplaza.
        {products && <> Hoy tienen foto {withPhoto} de {products.length} productos.</>}
      </p>
      {error && <Message tone="error">{error}</Message>}
      <label className={`fotos-cantidad__zona${dragging ? " fotos-cantidad__zona--activa" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={drop}>
        <span className="cuerpo">Soltá las fotos acá o <u>elegilas desde la compu</u></span>
        <span className="cuerpo-s suave">WebP, PNG o JPG. Se achican a 900 px antes de subir (unos 30 KB cada una).</span>
        <input className="sr" type="file" multiple accept="image/webp,image/png,image/jpeg"
          onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
      </label>

      {files.length > 0 && (
        <div className="pila pila--s">
          <ul className="fotos-cantidad__resumen">
            <li><b>{plan.matched.length}</b> listas para subir{plan.matched.some((m) => m.replaces) ? ` (${plan.matched.filter((m) => m.replaces).length} reemplazan una foto)` : ""}</li>
            {plan.unknown.length > 0 && <li><b>{plan.unknown.length}</b> sin producto con ese código: {plan.unknown.map((u) => u.file.name).join(", ")}</li>}
            {plan.invalid.length > 0 && <li><b>{plan.invalid.length}</b> con un nombre que no es un código de barras: {plan.invalid.map((f) => f.name).join(", ")}</li>}
            {plan.repeated.length > 0 && <li><b>{plan.repeated.length}</b> repetidas (se usa la primera): {plan.repeated.map((r) => r.file.name).join(", ")}</li>}
          </ul>
          {plan.matched.length > 0 && (
            <div className="tabla-marco">
              <table className="tabla tabla--compacta">
                <thead><tr><th>Archivo</th><th>Producto</th><th></th></tr></thead>
                <tbody>
                  {plan.matched.map((m) => (
                    <tr key={m.barcode}><td>{m.file.name}</td><td>{m.product.name}</td><td>{m.replaces ? "Reemplaza la foto" : "Foto nueva"}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="fila">
            <Button icon="check" disabled={plan.matched.length === 0 || progress !== null} loading={progress !== null} onClick={() => void upload()}>
              {progress ? `Subiendo ${progress.done} de ${progress.total}…` : `Subir ${plan.matched.length} fotos`}
            </Button>
            <Button variant="fantasma" disabled={progress !== null} onClick={() => setFiles([])}>Vaciar</Button>
          </div>
        </div>
      )}
      {result && (
        <Message tone={result.failed.length ? "aviso" : "exito"}>
          Se subieron {result.ok} fotos.
          {result.failed.length > 0 && ` No se pudieron subir ${result.failed.length}: ${result.failed.map((f) => `${f.name} (${f.message})`).join("; ")}`}
        </Message>
      )}
    </section>
  );
}
