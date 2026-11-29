import { type FormEvent, useCallback, useEffect, useState } from "react";
import { getSupabase } from "../../shared/supabase/client";
import { fetchAllPages } from "../../shared/supabase/paging";
import { Button, EmptyState, Message, SelectField, TextField } from "../../shared/ui";
import {
  SHOWCASE_LIMIT, SHOWCASE_SECTIONS, STORY_LIMIT, cleanStory, fitInside, itemsOf, matchProducts, moveItem, nextPosition,
  photoPath, photoProblem, type ShowcaseItem, type ShowcaseSection
} from "./showcaseRules";

const BUCKET = "vitrina";
type ProductOption = { id: string; name: string; brand: string | null };

/** La foto elegida, achicada y pasada a WebP en el navegador antes de subirla. */
async function toWebp(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const { width, height } = fitInside(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  // Safari puede no saber hacer WebP y devuelve PNG: entonces va en JPEG, que pesa poco igual.
  const webp = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.86));
  const blob = webp?.type === "image/webp" ? webp : await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.86));
  if (!blob) throw new Error("No se pudo preparar la foto. Probá con otra.");
  return blob;
}

async function uploadPhoto(productId: string, file: File): Promise<string> {
  const problem = photoProblem(file);
  if (problem) throw new Error(problem);
  const blob = await toWebp(file);
  const path = photoPath(productId, Date.now(), blob.type === "image/jpeg" ? "jpg" : "webp");
  const { error } = await getSupabase().storage.from(BUCKET).upload(path, blob, { contentType: blob.type });
  if (error) throw new Error(`No se pudo subir la foto: ${error.message}`);
  return path;
}

/** Borra fotos que ya no se usan. Si falla no se frena lo que se estaba haciendo: queda una foto de más. */
async function removePhotos(paths: string[]): Promise<boolean> {
  if (paths.length === 0) return true;
  const { error } = await getSupabase().storage.from(BUCKET).remove(paths);
  return !error;
}

function publicUrl(path: string): string {
  return getSupabase().storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

/**
 * Vitrinas del sitio público (Destacados y Novedades): qué producto va en cada una, con su foto
 * y un texto corto. El precio y la disponibilidad los toma el sitio de la lista de precios.
 */
export function ShowcaseManager() {
  const [items, setItems] = useState<ShowcaseItem[] | null>(null);
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const sb = getSupabase();
    const [showcase, rows] = await Promise.all([
      sb.from("showcase_items").select("id, section, product_id, position, photo_path, story").order("position"),
      fetchAllPages((from, to) => sb.from("products").select("id, name, brands(name)").eq("active", true).order("name").range(from, to))
    ]);
    if (showcase.error) return setError(showcase.error.message);
    setItems(showcase.data as ShowcaseItem[]);
    setProducts(rows.map((row) => ({ id: row.id, name: row.name, brand: (row.brands as { name: string } | null)?.name ?? null })));
  }, []);

  useEffect(() => { void load().catch((err: unknown) => setError(err instanceof Error ? err.message : "No se pudieron cargar las vitrinas.")); }, [load]);

  /** Corre una acción y dice si salió bien: los formularios se vacían sólo en ese caso. */
  async function act(action: () => Promise<string>): Promise<boolean> {
    setBusy(true);
    setError("");
    setSaved("");
    try {
      setSaved(await action());
      await load();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  const nameOf = (productId: string) => {
    const product = products.find((p) => p.id === productId);
    return product ? `${product.name}${product.brand ? ` · ${product.brand}` : ""}` : "Producto archivado";
  };

  if (!items) return error ? <Message tone="error">{error}</Message> : <span className="esqueleto" aria-label="Cargando…" />;

  return (
    <div className="pila">
      <p className="cuerpo-s suave">
        Lo que se muestra en el sitio público, arriba de la lista de precios. Conviene una foto del envase con fondo
        blanco o transparente. El precio y si hay stock los toma el sitio de la lista; acá no se cargan.
      </p>
      {error && <Message tone="error">{error}</Message>}
      {saved && <Message tone="exito">{saved}</Message>}
      <div className="reja-2">
        {SHOWCASE_SECTIONS.map((section) => {
          const own = itemsOf(items, section.id);
          const used = new Set(own.map((item) => item.product_id));
          return (
            <section key={section.id} className="carta carta--sin-relleno" aria-labelledby={`vitrina-${section.id}`}>
              <div className="carta__cabecera">
                <div className="pila pila--s">
                  <h3 className="titulo-seccion" id={`vitrina-${section.id}`}>{section.label}</h3>
                  <span className="meta">{section.help} {own.length} de {SHOWCASE_LIMIT}.</span>
                </div>
              </div>
              {own.length === 0 ? (
                <EmptyState title="Sin productos" icon="storefront">El sitio muestra los de siempre hasta que agregues el primero.</EmptyState>
              ) : (
                <ul className="lista lista--plana" aria-label={`Productos de ${section.label}`}>
                  {own.map((item, index) => (
                    <ShowcaseRow key={item.id} item={item} name={nameOf(item.product_id)} first={index === 0} last={index === own.length - 1} busy={busy}
                      onMove={(step) => act(async () => {
                        for (const change of moveItem(items, item.id, step)) {
                          const { error: err } = await getSupabase().from("showcase_items").update({ position: change.position }).eq("id", change.id);
                          if (err) throw new Error(err.message);
                        }
                        return "Orden guardado.";
                      })}
                      onSave={(story, file) => act(async () => {
                        const changes: { story: string | null; photo_path?: string } = { story: cleanStory(story) };
                        if (file) changes.photo_path = await uploadPhoto(item.product_id, file);
                        const { error: err } = await getSupabase().from("showcase_items").update(changes).eq("id", item.id);
                        if (err) {
                          if (changes.photo_path) await removePhotos([changes.photo_path]);
                          throw new Error(err.message);
                        }
                        const cleaned = file && item.photo_path ? await removePhotos([item.photo_path]) : true;
                        return `Se guardó ${nameOf(item.product_id)}.${cleaned ? "" : " La foto anterior no se pudo borrar; no afecta al sitio."}`;
                      })}
                      onRemove={() => act(async () => {
                        const { error: err } = await getSupabase().from("showcase_items").delete().eq("id", item.id);
                        if (err) throw new Error(err.message);
                        const cleaned = item.photo_path ? await removePhotos([item.photo_path]) : true;
                        return `Se sacó ${nameOf(item.product_id)} de ${section.label}.${cleaned ? "" : " La foto no se pudo borrar; no afecta al sitio."}`;
                      })} />
                  ))}
                </ul>
              )}
              {own.length < SHOWCASE_LIMIT && (
                <AddForm section={section.id} label={section.label} busy={busy}
                  products={products.filter((p) => !used.has(p.id))}
                  onAdd={(productId, story, file) => act(async () => {
                    const path = await uploadPhoto(productId, file);
                    const { error: err } = await getSupabase().from("showcase_items").insert({
                      section: section.id, product_id: productId, position: nextPosition(items, section.id), photo_path: path, story: cleanStory(story)
                    });
                    if (err) {
                      await removePhotos([path]);
                      // Tope de la base (otra pestaña ya completó la vitrina): se recarga para mostrarla llena.
                      if (err.code === "23514" && err.message.includes("ya tiene")) {
                        await load();
                        throw new Error(`${section.label} ya tiene ${SHOWCASE_LIMIT} productos (se agregó uno desde otra pantalla): sacá uno antes de agregar otro.`);
                      }
                      throw new Error(err.message);
                    }
                    return `${nameOf(productId)} quedó en ${section.label}.`;
                  })} />
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}

function ShowcaseRow({ item, name, first, last, busy, onMove, onSave, onRemove }: {
  item: ShowcaseItem; name: string; first: boolean; last: boolean; busy: boolean;
  onMove: (step: -1 | 1) => void; onSave: (story: string, file: File | null) => Promise<boolean>; onRemove: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [story, setStory] = useState(item.story ?? "");
  const [file, setFile] = useState<File | null>(null);
  return (
    <li className="vitrina-admin__fila">
      {item.photo_path
        ? <img className="vitrina-admin__foto" src={publicUrl(item.photo_path)} alt="" loading="lazy" />
        : <span className="vitrina-admin__foto vitrina-admin__foto--sin" aria-hidden="true" />}
      <div className="lista__principal">
        <span className="lista__titulo">{name}</span>
        {!editing && <span className="lista__meta">{item.story ?? "Sin texto"}{item.photo_path ? "" : " · Sin foto: el sitio no lo muestra"}</span>}
        {editing && (
          <form className="pila pila--s" onSubmit={async (e: FormEvent) => { e.preventDefault(); if (await onSave(story, file)) { setEditing(false); setFile(null); } }}>
            <TextField label="Texto" help={`Una o dos frases, sin precio. Hasta ${STORY_LIMIT} caracteres.`} maxLength={STORY_LIMIT}
              value={story} onChange={(e) => setStory(e.target.value)} />
            <label className="campo">
              <span className="campo__etiqueta">Foto nueva (opcional)</span>
              <input type="file" accept="image/webp,image/png,image/jpeg" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
            <div className="fila">
              <Button type="submit" size="compacto" icon="check" loading={busy}>Guardar</Button>
              <Button type="button" variant="fantasma" size="compacto" onClick={() => setEditing(false)}>Cancelar</Button>
            </div>
          </form>
        )}
      </div>
      {!editing && (
        <div className="fila vitrina-admin__acciones">
          <Button variant="fantasma" size="compacto" disabled={first || busy} onClick={() => onMove(-1)} aria-label={`Subir ${name}`}>↑</Button>
          <Button variant="fantasma" size="compacto" disabled={last || busy} onClick={() => onMove(1)} aria-label={`Bajar ${name}`}>↓</Button>
          <Button variant="fantasma" size="compacto" disabled={busy} onClick={() => setEditing(true)} aria-label={`Editar ${name}`}>Editar</Button>
          <Button variant="fantasma" size="compacto" disabled={busy} onClick={onRemove} aria-label={`Sacar ${name}`}>Sacar</Button>
        </div>
      )}
    </li>
  );
}

function AddForm({ section, label, products, busy, onAdd }: {
  section: ShowcaseSection; label: string; products: ProductOption[]; busy: boolean;
  onAdd: (productId: string, story: string, file: File) => Promise<boolean>;
}) {
  const [productId, setProductId] = useState("");
  const [search, setSearch] = useState("");
  const [story, setStory] = useState("");
  const found = matchProducts(products, search);
  // El elegido sigue en la lista aunque la búsqueda cambie, para no perderlo de vista.
  const options = productId && !found.some((p) => p.id === productId) ? [...products.filter((p) => p.id === productId), ...found] : found;
  const [file, setFile] = useState<File | null>(null);
  const [inputKey, setInputKey] = useState(0);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!productId || !file) return;
    if (!(await onAdd(productId, story, file))) return;
    setProductId("");
    setSearch("");
    setStory("");
    setFile(null);
    setInputKey((k) => k + 1);
  }
  return (
    <form className="relleno pila" onSubmit={submit} aria-label={`Agregar a ${label}`}>
      <TextField label="Buscar producto" type="search" placeholder="Nombre o marca" value={search}
        onChange={(e) => setSearch(e.target.value)} help={search ? `${found.length} producto(s)` : undefined} />
      <SelectField label={`Agregar a ${label}`} value={productId} onChange={(e) => setProductId(e.target.value)}>
        <option value="">{found.length === 0 ? "Ningún producto coincide" : "Elegí un producto…"}</option>
        {options.map((p) => <option key={p.id} value={p.id}>{p.name}{p.brand ? ` · ${p.brand}` : ""}</option>)}
      </SelectField>
      <label className="campo">
        <span className="campo__etiqueta">Foto</span>
        <input key={inputKey} type="file" accept="image/webp,image/png,image/jpeg" required
          data-section={section} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </label>
      <TextField label="Texto (opcional)" help={`Una o dos frases, sin precio. Hasta ${STORY_LIMIT} caracteres.`} maxLength={STORY_LIMIT}
        value={story} onChange={(e) => setStory(e.target.value)} />
      <Button type="submit" icon="add" loading={busy} disabled={!productId || !file}>Agregar a {label}</Button>
    </form>
  );
}
