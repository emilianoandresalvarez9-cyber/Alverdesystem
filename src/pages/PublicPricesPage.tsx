import { type FormEvent, useState } from "react";
import { EmptyState, Icon, Message, SelectField, TextField } from "../shared/ui";
import { ThemeToggle } from "../shared/theme/ThemeToggle";
import { usePriceList } from "../modules/storefront/usePriceList";
import { BurstHero } from "../modules/storefront/BurstHero";
import { SproutMark } from "../modules/storefront/SproutMark";
import { ProductShowcase } from "../modules/storefront/ProductShowcase";
import { FEATURED_PRODUCTS, NEW_PRODUCTS, OPENING_HOURS, PHONE_DISPLAY, WHATSAPP_GREETING, telHref, whatsappHref, type FeaturedProduct } from "../modules/storefront/shopInfo";
import {
  EMPTY_PRICE_FILTERS,
  availabilityNote,
  findProduct,
  liveOffer,
  categoriesOf,
  countText,
  filterProducts,
  groupByCategory,
  priceText,
  updatedLabel,
  type PriceListFilters,
  type PublicProduct
} from "../modules/storefront/priceList";

/** El brote de la marca arriba del eslogan, como origen del estallido de productos. */
const HERO_WITH_SPROUT = true;

/**
 * Sitio público de la dietética. La portada presenta la marca; debajo, la lista de precios se
 * lee como la de un local: por rubro, con el precio a la derecha, y avisa sólo lo que no es
 * normal (quedan pocas, no hay). No pide sesión y muestra sólo lo que la base publica (RNF-04).
 */
export function PublicPricesPage() {
  const { products, branches, branchId, setBranchId, isLoading, failed, updatedAt, now, changed } = usePriceList();
  const [filters, setFilters] = useState<PriceListFilters>(EMPTY_PRICE_FILTERS);

  const categories = categoriesOf(products);
  const visible = filterProducts(products, filters);
  const groups = groupByCategory(visible);
  const currentBranch = branches.find((b) => b.id === branchId) ?? branches[0];
  const located = branches.filter((b) => b.address);
  const live = updatedAt !== null && !failed;
  const whatsapp = whatsappHref(WHATSAPP_GREETING);
  // Las vitrinas muestran el precio y el stock de hoy del producto, si el local lo tiene cargado.
  const offerFor = (product: FeaturedProduct) => liveOffer(findProduct(products, product.find));
  // El buscador de la cabecera escribe en el de la lista; al enviar, baja hasta ella.
  const goToList = (event: FormEvent) => {
    event.preventDefault();
    document.getElementById("precios")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  // «Ver en la lista»: deja la lista filtrada por ese producto, sin rubro ni filtro de stock.
  const seeInList = (product: FeaturedProduct) => setFilters({ ...EMPTY_PRICE_FILTERS, search: findProduct(products, product.find)?.name ?? product.name });

  return (
    <div className="sitio">
      <div className="sitio__entrada">
        <div className="sitio__aviso">
          <div className="sitio__ancho sitio__aviso-fila">
            <p>{OPENING_HOURS.map((row) => <span key={row.days}>{row.days}, {row.hours}</span>)}</p>
            <a href={telHref()}>{PHONE_DISPLAY}</a>
          </div>
        </div>

        <header className="sitio__cabecera">
          <div className="sitio__ancho sitio__barra">
            <nav className="sitio__nav" aria-label="Secciones">
              <a href="#productos">Destacados</a>
              <a href="#novedades">Novedades</a>
              <a href="#precios">Lista de precios</a>
              <a href="#contacto">Horarios y contacto</a>
            </nav>
            <a className="sitio__marca" href="/precios.html" aria-label="Alverde, dietética natural">
              <SproutMark size={36} />
              <span className="sitio__nombre">alverde</span>
            </a>
            <form className="sitio__busqueda" role="search" onSubmit={goToList}>
              <label className="visualmente-oculto" htmlFor="sitio-busqueda">Buscar un producto</label>
              <input id="sitio-busqueda" type="search" placeholder="¿Qué estás buscando?" value={filters.search}
                onChange={(event) => setFilters({ ...filters, search: event.target.value })} />
              <button type="submit" aria-label="Buscar en la lista de precios"><Icon name="search" /></button>
            </form>
          </div>
        </header>

        <BurstHero sprout={HERO_WITH_SPROUT} title="Comer rico y sano, todos los días.">
          <p className="portada__bajada">
            Mirá qué hay hoy en el local y a cuánto está. La lista sale de nuestra caja, así que
            siempre está al día.
          </p>
          <div className="portada__acciones">
            <a className="portada__accion" href="#precios">Ver la lista de precios</a>
            <a className="portada__enlace" href={whatsapp} target="_blank" rel="noopener noreferrer">o escribinos por WhatsApp</a>
          </div>
        </BurstHero>
      </div>

      <main className="sitio__contenido">
        <section className="sitio__ancho sitio__seccion" id="productos" aria-labelledby="destacados-titulo">
          <div className="sitio__encabezado">
            <h2 className="sitio__subtitulo" id="destacados-titulo">Destacados</h2>
            <p className="sitio__nota">Lo que más sale del local.</p>
          </div>
          <ProductShowcase label="Productos destacados" products={FEATURED_PRODUCTS} offerFor={offerFor} offersLoading={isLoading} onSeeInList={seeInList} />
        </section>

        <section className="sitio__ancho sitio__seccion" id="novedades" aria-labelledby="novedades-titulo">
          <div className="sitio__encabezado">
            <h2 className="sitio__subtitulo" id="novedades-titulo">Novedades</h2>
            <p className="sitio__nota">Lo último que entró.</p>
          </div>
          <ProductShowcase label="Novedades" tone="panel" products={NEW_PRODUCTS} offerFor={offerFor} offersLoading={isLoading} onSeeInList={seeInList} />
        </section>

        <section className="sitio__ancho sitio__seccion" id="precios" aria-labelledby="precios-titulo">
          <div className="sitio__encabezado">
            <h2 className="sitio__subtitulo" id="precios-titulo">Lista de precios</h2>
            <p className="sitio__estado" role="status">
              <span className={live ? "sitio__vivo" : "sitio__vivo sitio__vivo--sin"} aria-hidden="true" />
              {updatedAt === null
                ? (failed ? "Sin conexión con el local" : "Cargando precios…")
                : `${updatedLabel(updatedAt, now)}${currentBranch && branches.length > 1 ? `, sucursal ${currentBranch.name}` : ""}`}
            </p>
          </div>

          {failed && updatedAt !== null && (
            <Message tone="aviso">No pudimos actualizar la lista. Mostramos la última que llegó; se vuelve a intentar sola.</Message>
          )}

          <div className="lista-barra">
            <TextField
              label="Buscar un producto"
              hideLabel
              icon="search"
              type="search"
              placeholder="Buscar por producto, marca o rubro"
              value={filters.search}
              onChange={(event) => setFilters({ ...filters, search: event.target.value })}
            />
            {branches.length > 1 && (
              <SelectField label="Sucursal" inline value={currentBranch?.id ?? ""} onChange={(event) => setBranchId(event.target.value)}>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </SelectField>
            )}
            <label className="lista-barra__stock">
              <input type="checkbox" checked={filters.onlyAvailable}
                onChange={(event) => setFilters({ ...filters, onlyAvailable: event.target.checked })} />
              Sólo lo que hay en stock
            </label>
          </div>

          {categories.length > 1 && (
            <div className="rubros" role="group" aria-label="Rubros">
              <button type="button" className="rubro" aria-pressed={filters.category === ""}
                onClick={() => setFilters({ ...filters, category: "" })}>Todo</button>
              {categories.map((category) => (
                <button key={category} type="button" className="rubro" aria-pressed={filters.category === category}
                  onClick={() => setFilters({ ...filters, category })}>{category}</button>
              ))}
            </div>
          )}

          {isLoading && <PriceListSkeleton />}

          {!isLoading && failed && updatedAt === null && (
            <>
              <Message tone="error">No pudimos traer la lista de precios. Revisá tu conexión; la página vuelve a intentar sola.</Message>
              <PriceListSkeleton />
            </>
          )}

          {!isLoading && updatedAt !== null && products.length === 0 && (
            <EmptyState title="Todavía no hay productos publicados" icon="storefront">
              Cuando el local cargue productos con precio, aparecen acá.
            </EmptyState>
          )}

          {!isLoading && products.length > 0 && visible.length === 0 && (
            <EmptyState title="Sin resultados" icon="search">Probá con otra palabra o quitá los filtros.</EmptyState>
          )}

          {!isLoading && visible.length > 0 && (
            <>
              <div className="precios">
                {groups.map((group) => (
                  <section key={group.category} className="precios__rubro" aria-label={group.category}>
                    <h3 className="precios__titulo">{group.category}</h3>
                    <ul className="precios__lista">
                      {group.products.map((product) => <PriceRows key={product.id} product={product} changed={changed} />)}
                    </ul>
                  </section>
                ))}
              </div>
              <p className="sitio__nota">
                {countText(visible.length, products.length)}. Lo que no dice nada al lado está disponible.
              </p>
            </>
          )}
        </section>

        <section className="sitio__ancho sitio__seccion" id="contacto" aria-labelledby="contacto-titulo">
          <h2 className="sitio__subtitulo" id="contacto-titulo">Horarios y contacto</h2>
          <div className="contacto">
            <div className="contacto__bloque">
              <h3 className="contacto__rotulo">Abrimos</h3>
              <dl className="contacto__horarios">
                {OPENING_HOURS.map((row) => (
                  <div key={row.days} className="contacto__fila">
                    <dt>{row.days}</dt>
                    <dd>{row.hours}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <div className="contacto__bloque">
              <h3 className="contacto__rotulo">Escribinos o llamanos</h3>
              <p className="contacto__ayuda">¿Buscás algo en particular o querés que te lo guardemos?</p>
              <a className="contacto__telefono" href={telHref()}><Icon name="call" />{PHONE_DISPLAY}</a>
              <a className="contacto__whatsapp" href={whatsapp} target="_blank" rel="noopener noreferrer">Escribinos por WhatsApp</a>
            </div>
            {located.length > 0 && (
              <div className="contacto__bloque">
                <h3 className="contacto__rotulo">Dónde estamos</h3>
                <ul className="contacto__lugares">
                  {located.map((b) => (
                    <li key={b.id}><strong>{b.name}</strong><span>{b.address}</span></li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </section>
      </main>

      <footer className="sitio__pie">
        <div className="sitio__ancho sitio__pie-fila">
          <div className="sitio__marca">
            <SproutMark size={36} />
            <span className="sitio__nombre">alverde</span>
          </div>
          <p>
            Los precios pueden cambiar sin aviso. La disponibilidad es orientativa: consultá en el local
            o al <a href={telHref()}>{PHONE_DISPLAY}</a>.
          </p>
          <div className="sitio__pie-enlaces">
            <ThemeToggle />
            <a href="/">Ingreso del personal</a>
          </div>
        </div>
      </footer>
    </div>
  );
}

/** Un producto en la lista: su nombre y, debajo, cada presentación con el precio a la derecha. */
/** Anchos de los renglones del esqueleto: desparejos, como una lista de verdad. */
const SKELETON_ROWS = [[62, 34], [48, 40], [71, 28], [55, 36]] as const;

/**
 * La forma de la lista mientras carga (o mientras reintenta sin conexión): dos rubros con sus
 * renglones en gris. Le dice al visitante que algo está llegando y dónde va a aparecer.
 */
function PriceListSkeleton() {
  return (
    <div className="precios precios--espera" aria-hidden="true">
      {[0, 1].map((group) => (
        <div key={group} className="precios__rubro">
          <span className="esqueleto esqueleto--titulo" style={{ width: group === 0 ? "38%" : "30%" }} />
          {SKELETON_ROWS.map(([name, detail], row) => (
            <div key={row} className="renglon">
              <span className="esqueleto" style={{ width: `${name}%` }} />
              <div className="renglon__linea">
                <span className="esqueleto" style={{ width: `${detail}%` }} />
                <span className="renglon__puntos" />
                <span className="esqueleto" style={{ width: "64px" }} />
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function PriceRows({ product, changed }: { product: PublicProduct; changed: ReadonlySet<string> }) {
  return (
    <li className="renglon">
      <p className="renglon__producto">
        <span className="renglon__nombre">{product.name}</span>
        {product.brand && <span className="renglon__marca">{product.brand}</span>}
      </p>
      <ul className="renglon__presentaciones">
        {product.presentations.map((presentation) => {
          const note = availabilityNote(presentation);
          return (
            <li key={presentation.id} className={`renglon__linea renglon__linea--${presentation.availability}`}>
              <span className="renglon__que">
                {presentation.name}
                {note && <span className="renglon__aviso">{note}</span>}
              </span>
              <span className="renglon__puntos" aria-hidden="true" />
              <span className={changed.has(presentation.id) ? "precio sitio__precio--cambio" : "precio"}>{priceText(presentation)}</span>
            </li>
          );
        })}
      </ul>
    </li>
  );
}
