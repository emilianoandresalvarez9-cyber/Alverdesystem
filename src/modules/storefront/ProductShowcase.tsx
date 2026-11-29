import { type CSSProperties, type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from "react";
import { Icon } from "../../shared/ui";
import { featuredPhotoSrc, type FeaturedProduct } from "./shopInfo";
import type { LiveOffer } from "./priceList";

/** Cuánto hay que arrastrar la foto para pasar de producto, en px. */
const DRAG_TO_CHANGE = 64;
/** Lo que dura el cambio (storefront.css, «Vitrina»): pasado esto, la ficha anterior se oculta. */
const CHANGE_MS = 1000;

/** Índice siguiente o anterior, dando la vuelta. */
export function stepIndex(current: number, step: 1 | -1, total: number): number {
  return (current + step + total) % total;
}

/** Hacia dónde se mueve la vitrina al ir de un producto a otro por las miniaturas. */
export function directionTo(current: number, target: number): 1 | -1 {
  return target > current ? 1 : -1;
}

/**
 * Vitrina de productos: la foto a la izquierda y su texto a la derecha. Al cambiar, la foto nueva
 * entra desde la derecha y cruza hasta su lugar empujando el texto anterior; después aparece el
 * texto nuevo. Se cambia con las flechas, las miniaturas, el teclado o arrastrando la foto.
 * No avanza sola. El movimiento es CSS y se apaga con «reducir movimiento».
 */
export function ProductShowcase({ label, products, offerFor, offersLoading = false, onSeeInList, tone = "claro" }: {
  /** Nombre de la vitrina para lectores de pantalla: «Productos destacados». */
  label: string;
  products: readonly FeaturedProduct[];
  /** Precio y stock de hoy según la lista; null si el local no lo tiene cargado. */
  offerFor: (product: FeaturedProduct) => LiveOffer | null;
  /** La lista todavía está llegando: en el lugar del precio va un esqueleto. */
  offersLoading?: boolean;
  /** Lleva a la lista de precios ya filtrada por ese producto. */
  onSeeInList: (product: FeaturedProduct) => void;
  /** «panel» usa el fondo de la marca, para distinguir una vitrina de la otra. */
  tone?: "claro" | "panel";
}) {
  const total = products.length;
  const [index, setIndex] = useState(0);
  const [leaving, setLeaving] = useState<number | null>(null);
  const [direction, setDirection] = useState<1 | -1>(1);
  // Fotos que ya cargaron: hasta entonces el círculo de fondo late, como un esqueleto.
  const [loaded, setLoaded] = useState<ReadonlySet<string>>(new Set());
  const markLoaded = (slug: string) => setLoaded((previous) => (previous.has(slug) ? previous : new Set(previous).add(slug)));
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<{ startX: number; moved: number } | null>(null);

  useEffect(() => {
    if (leaving === null) return;
    const timer = window.setTimeout(() => setLeaving(null), CHANGE_MS);
    return () => window.clearTimeout(timer);
  }, [leaving, index]);

  function show(target: number, towards: 1 | -1) {
    if (target === index) return;
    setDirection(towards);
    setLeaving(index);
    setIndex(target);
  }
  const next = () => show(stepIndex(index, 1, total), 1);
  const previous = () => show(stepIndex(index, -1, total), -1);

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === "ArrowRight") { event.preventDefault(); next(); }
    if (event.key === "ArrowLeft") { event.preventDefault(); previous(); }
  }

  // Arrastre: la foto sigue al dedo o al mouse; al soltar, si pasó el umbral, cambia de producto.
  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if ((event.target as HTMLElement).closest("a, button")) return;
    drag.current = { startX: event.clientX, moved: 0 };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }
  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    drag.current.moved = event.clientX - drag.current.startX;
    stage.current?.style.setProperty("--arrastre", `${drag.current.moved}px`);
    stage.current?.classList.toggle("vitrina__escena--arrastrando", Math.abs(drag.current.moved) > 4);
  }
  function onPointerEnd() {
    if (!drag.current) return;
    const moved = drag.current.moved;
    drag.current = null;
    stage.current?.style.removeProperty("--arrastre");
    stage.current?.classList.remove("vitrina__escena--arrastrando");
    if (moved <= -DRAG_TO_CHANGE) next();
    else if (moved >= DRAG_TO_CHANGE) previous();
  }

  const current = products[index]!;
  return (
    <div className={tone === "panel" ? "vitrina vitrina--panel" : "vitrina"} role="group" aria-roledescription="carrusel" aria-label={label} onKeyDown={onKeyDown}>
      <div
        ref={stage}
        className="vitrina__escena"
        style={{ "--sentido": direction } as CSSProperties}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
      >
        {products.map((product, position) => {
          const offer = offerFor(product);
          const state = position === index ? "activa" : position === leaving ? "saliente" : "oculta";
          return (
            <article key={product.slug} className={`vitrina__ficha vitrina__ficha--${state}`} aria-hidden={position !== index}>
              <div className={loaded.has(product.slug) ? "vitrina__foto-caja" : "vitrina__foto-caja vitrina__foto-caja--espera"}>
                <span className="vitrina__plato" />
                <img
                  className="vitrina__foto" src={featuredPhotoSrc(product)} alt={`${product.name} ${product.brand}`} draggable={false}
                  loading={position === 0 ? "eager" : "lazy"}
                  ref={(image) => { if (image?.complete && image.naturalWidth > 0) markLoaded(product.slug); }}
                  onLoad={() => markLoaded(product.slug)}
                />
              </div>
              <div className="vitrina__texto">
                <p className="vitrina__marca">{product.brand}</p>
                <h3 className="vitrina__nombre">{product.name}</h3>
                <p className="vitrina__bio">{product.story}</p>
                {!offer && offersLoading && (
                  <p className="vitrina__oferta" aria-hidden="true"><span className="esqueleto vitrina__precio-espera" /></p>
                )}
                {offer && (
                  <p className="vitrina__oferta">
                    <span className="precio vitrina__precio">{offer.price}</span>
                    <span className="vitrina__presentacion">{offer.presentation}</span>
                    {offer.note && <span className="vitrina__aviso">{offer.note}</span>}
                  </p>
                )}
                <a className="vitrina__enlace" href="#precios" tabIndex={position === index ? undefined : -1} onClick={() => onSeeInList(product)}>
                  {offer || offersLoading ? "Ver en la lista de precios" : "Buscar en la lista de precios"}
                </a>
              </div>
            </article>
          );
        })}
      </div>

      <div className="vitrina__controles">
        <button type="button" className="vitrina__flecha vitrina__flecha--anterior" onClick={previous} aria-label="Producto anterior">
          <Icon name="chevron_right" />
        </button>
        <ul className="vitrina__miniaturas">
          {products.map((product, position) => (
            <li key={product.slug}>
              <button
                type="button"
                className="vitrina__miniatura"
                aria-label={`Ver ${product.name} ${product.brand}`}
                aria-current={position === index ? "true" : undefined}
                onClick={() => show(position, directionTo(index, position))}
              >
                <img src={featuredPhotoSrc(product)} alt="" loading="lazy" draggable={false} />
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className="vitrina__flecha" onClick={next} aria-label="Producto siguiente">
          <Icon name="chevron_right" />
        </button>
      </div>
      <p className="visualmente-oculto" aria-live="polite">Producto {index + 1} de {total}: {current.name} {current.brand}</p>
    </div>
  );
}
