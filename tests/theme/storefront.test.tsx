import { describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import type { PriceListState } from "../../src/modules/storefront/usePriceList";
import { groupProducts } from "../../src/modules/storefront/priceList";
import { BURST_ITEMS } from "../../src/modules/storefront/BurstHero";
import { FEATURED_PRODUCTS, NEW_PRODUCTS, SHOWCASE_PRODUCTS } from "../../src/modules/storefront/shopInfo";

/**
 * Sitio público (precios.html): identidad propia (lima y brote) sin romper las reglas del sistema.
 * La hoja tiene una paleta --sitio-* para los dos temas y fuera de ella no fija colores.
 */
const root = process.cwd();
const read = (rel: string) => readFileSync(join(root, rel), "utf8");
const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const definedVars = (css: string) => new Set([...stripComments(css).matchAll(/(--[a-zA-Z0-9-]+)\s*:/g)].map((m) => m[1]));
const usedVars = (css: string) => new Set([...stripComments(css).matchAll(/var\(\s*(--[a-zA-Z0-9-]+)/g)].map((m) => m[1]));

describe("src/styles/storefront.css", () => {
  const sheet = stripComments(read("src/styles/storefront.css"));

  it("los colores sueltos viven sólo en la paleta --sitio-*", () => {
    const withoutPalette = sheet.replace(/--sitio-[a-z-]+\s*:[^;]+;/g, "");
    const literal = withoutPalette.match(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|color-mix)\(|\b(?:white|black|red|green|blue|gray|grey)\b(?!-)/g);
    expect(literal, `colores fuera de la paleta: ${literal?.join(", ")}`).toBeNull();
  });

  it("la marca usa la lima #e1ff82 y el tema oscuro redefine el panel", () => {
    expect(sheet).toMatch(/--sitio-lima:\s*#e1ff82/);
    expect(sheet).toMatch(/\[data-theme="midnight-bio"\] \.sitio\s*\{[^}]*--sitio-panel:/);
  });

  it("cada variable que usa está definida en la hoja, en tokens.css o en los dos temas", () => {
    const botanical = definedVars(read("src/styles/themes/alverde-botanical.css"));
    const midnight = definedVars(read("src/styles/themes/midnight-bio.css"));
    const tokens = definedVars(read("src/styles/tokens.css"));
    const local = definedVars(sheet);
    // Las del estallido (posición, tamaño y giro de cada foto) las pone BurstHero en línea.
    const inline = new Set([...read("src/modules/storefront/BurstHero.tsx").matchAll(/"(--[a-z-]+)"[:,]/g)].map((m) => m[1]));
    const missing = [...usedVars(sheet)].filter((v) => !local.has(v) && !inline.has(v) && !tokens.has(v) && !(botanical.has(v) && midnight.has(v)));
    expect(missing, `variables sin definir: ${missing.join(", ")}`).toEqual([]);
  });

  it("con «reducir movimiento» no queda ninguna animación", () => {
    const reduced = sheet.slice(sheet.indexOf("prefers-reduced-motion"));
    expect(reduced).toMatch(/\.sitio \*, \.sitio \*::after \{ animation:\s*none\s*!important/);
  });

  it("el estallido termina en el lugar de cada producto: sin animación se ven igual", () => {
    // La animación es `backwards` desde el centro; el estado normal de .estallido ya es el final.
    expect(sheet).toMatch(/\.estallido \{[^}]*transform: translate\(var\(--tx\), var\(--ty\)\) rotate\(var\(--giro\)\);[^}]*animation: sitio-estalla [^;]* backwards;/);
    expect(sheet).toMatch(/@keyframes sitio-estalla \{ from \{ opacity: 0; transform: translate\(0, 0\) scale\(0\.1\)/);
    expect(sheet).not.toMatch(/sitio-estalla[^;}]*infinite/);
  });

  it("los títulos usan Fraunces, servida desde el propio sitio", () => {
    expect(sheet).toMatch(/@font-face \{[^}]*font-family: "Fraunces";[^}]*url\("\.\.\/assets\/fonts\/fraunces-latin-full-normal\.woff2"\)/);
    expect(existsSync(join(root, "src/assets/fonts/fraunces-latin-full-normal.woff2"))).toBe(true);
    expect(existsSync(join(root, "src/assets/fonts/LICENSE-Fraunces.txt"))).toBe(true);
    expect(sheet).toMatch(/\.portada__titulo \{[^}]*var\(--sitio-titulos\)/);
  });
});

const state = vi.hoisted(() => ({ current: null as unknown }));
vi.mock("../../src/modules/storefront/usePriceList", () => ({ usePriceList: () => state.current }));
vi.mock("../../src/shared/theme/ThemeToggle", () => ({ ThemeToggle: () => null }));
const { PublicPricesPage } = await import("../../src/pages/PublicPricesPage");

const base: PriceListState = {
  products: [], branches: [], branchId: null, setBranchId: () => undefined,
  isLoading: false, failed: false, updatedAt: 1_000, now: 1_000, changed: new Set()
};
const rows = [
  { presentation_id: "c1", product_id: "f1", product_name: "Almendras", brand_name: "Del local", category_name: "Frutos secos", presentation_name: "Bolsa 250 g", sold_by_weight: false, price: 4000, availability: "disponible" },
  { presentation_id: "c2", product_id: "f1", product_name: "Almendras", brand_name: "Del local", category_name: "Frutos secos", presentation_name: "Granel", sold_by_weight: true, price: 14.8, availability: "ultimas" },
  { presentation_id: "c3", product_id: "f2", product_name: "Yerba", brand_name: null, category_name: null, presentation_name: "Paquete 500 g", sold_by_weight: false, price: 3200.5, availability: "sin_stock" }
];
const render = (patch: Partial<PriceListState>) => {
  state.current = { ...base, ...patch };
  return renderToStaticMarkup(<PublicPricesPage />);
};

const siteCss = stripComments(read("src/styles/storefront.css"));

describe("Sitio público: página", () => {
  it("muestra la marca con el brote, la portada animada y el acceso del personal", () => {
    const html = render({ products: groupProducts(rows) });
    expect(html).toContain('<span class="sitio__nombre">alverde</span>');
    expect(html).toMatch(/<svg class="brote"/);
    expect(html).toMatch(/<section class="portada portada--con-brote" aria-labelledby="sitio-titulo">/);
    expect(html).toMatch(/<svg class="brote portada__brote" width="96"/);
    expect(html).toMatch(/<h1 class="portada__titulo"[^>]*>Comer rico y sano, todos los días\.<\/h1>/);
    expect(html).toContain('<a href="/">Ingreso del personal</a>');
  });

  it("la lista va por rubro; cada presentación con su precio y sólo se avisa lo que no es normal", () => {
    const html = render({ products: groupProducts(rows) });
    expect([...html.matchAll(/<h3 class="precios__titulo">([^<]+)<\/h3>/g)].map((m) => m[1])).toEqual(["Frutos secos", "Otros productos"]);
    expect(html).toMatch(/<span class="renglon__nombre">Almendras<\/span><span class="renglon__marca">Del local<\/span>/);
    expect(html).toMatch(/<li class="renglon__linea renglon__linea--disponible"><span class="renglon__que">Bolsa 250 g<\/span><span class="renglon__puntos" aria-hidden="true"><\/span><span class="precio">\$4\.000<\/span><\/li>/);
    expect(html).toMatch(/renglon__linea--ultimas"><span class="renglon__que">Granel<span class="renglon__aviso">Queda poco<\/span><\/span>.*?<span class="precio">\$14\.800\/kg<\/span>/);
    expect(html).toMatch(/renglon__linea--sin_stock"><span class="renglon__que">Paquete 500 g<span class="renglon__aviso">Sin stock<\/span><\/span>.*?<span class="precio">\$3\.200,50<\/span>/);
    expect(html).not.toContain(">Disponible<");
    expect(html).toContain("2 productos. Lo que no dice nada al lado está disponible.");
  });

  it("resalta el precio que cambió en la última actualización, y sólo ese", () => {
    const html = render({ products: groupProducts(rows), changed: new Set(["c1"]) });
    expect(html.match(/sitio__precio--cambio/g)).toHaveLength(1);
    expect(html).toMatch(/<span class="precio sitio__precio--cambio">\$4\.000<\/span>/);
  });

  it("dice hace cuánto se actualizó y avisa si no pudo actualizar, sin borrar la lista", () => {
    expect(render({ products: groupProducts(rows), updatedAt: 1_000, now: 1_000 + 5 * 60_000 })).toContain("Actualizado hace 5 minutos");
    const stale = render({ products: groupProducts(rows), failed: true });
    expect(stale).toContain("No pudimos actualizar la lista");
    expect(stale).toContain("Almendras");
    expect(stale).toContain('class="sitio__vivo sitio__vivo--sin"');
  });

  it("sin lista y sin conexión explica qué pasó; con la base vacía, qué va a aparecer", () => {
    expect(render({ failed: true, updatedAt: null })).toContain("No pudimos traer la lista de precios");
    expect(render({})).toContain("Todavía no hay productos publicados");
  });

  it("con más de una sucursal deja elegir, y lista las que tienen dirección", () => {
    const html = render({
      products: groupProducts(rows),
      branches: [{ id: "b1", name: "Centro", address: "San Martín 100" }, { id: "b2", name: "Norte", address: null }]
    });
    expect(html).toMatch(/<select[^>]*><option value="b1" selected="">Centro<\/option><option value="b2">Norte<\/option><\/select>/);
    expect(html).toMatch(/<h3 class="contacto__rotulo">Dónde estamos<\/h3>/);
    expect(html).toContain("Actualizado recién, sucursal Centro");
    expect(html).toMatch(/<li><strong>Centro<\/strong><span>San Martín 100<\/span><\/li>/);
    expect(html).not.toMatch(/<strong>Norte<\/strong>/);
    expect(render({ products: groupProducts(rows), branches: [{ id: "b1", name: "Centro", address: null }] })).not.toContain("<select");
  });

  it("muestra horarios, teléfono y WhatsApp del local", () => {
    const html = render({ products: groupProducts(rows) });
    expect(html).toMatch(/<dt>Lunes a sábado<\/dt><dd>9 a 21 h<\/dd>/);
    expect(html).toMatch(/<dt>Domingos y feriados<\/dt><dd>9 a 14 h<\/dd>/);
    expect(html).toContain('href="tel:+5491168032383"');
    expect(html).toContain("+54 9 11 6803-2383");
    expect(html.match(/href="https:\/\/wa\.me\/5491168032383\?text=[^"]+" target="_blank" rel="noopener noreferrer"/g)).toHaveLength(2);
    // Arriba de todo, antes de la portada: horario y teléfono a la vista.
    expect(html.indexOf('class="sitio__aviso"')).toBeLessThan(html.indexOf('class="portada'));
    expect(html).toMatch(/<div class="sitio__ancho sitio__aviso-fila"><p><span>Lunes a sábado, 9 a 21 h<\/span><span>Domingos y feriados, 9 a 14 h<\/span><\/p><a href="tel:\+5491168032383">/);
    expect(html).toMatch(/<nav class="sitio__nav" aria-label="Secciones"><a href="#productos">Destacados<\/a><a href="#novedades">Novedades<\/a><a href="#precios">Lista de precios<\/a><a href="#contacto">Horarios y contacto<\/a><\/nav>/);
  });

  it("mientras carga muestra el esqueleto de la lista y del precio de cada vitrina", () => {
    const html = render({ isLoading: true, updatedAt: null });
    expect(html).toContain("Cargando precios…");
    expect(html).toContain('<div class="precios precios--espera" aria-hidden="true">');
    expect(html.match(/<span class="esqueleto vitrina__precio-espera"><\/span>/g)).toHaveLength(SHOWCASE_PRODUCTS.length);
    const showcases = html.slice(html.indexOf('<div class="vitrina"'), html.indexOf('id="precios"'));
    expect(showcases).not.toContain("Buscar en la lista de precios");
  });

  it("sin conexión deja el esqueleto debajo del aviso, porque sigue reintentando", () => {
    const html = render({ failed: true, updatedAt: null });
    expect(html).toContain("No pudimos traer la lista de precios");
    expect(html).toContain('<div class="precios precios--espera" aria-hidden="true">');
  });

  it("los enlaces a una sección bajan deslizando, salvo con «reducir movimiento»", () => {
    expect(siteCss).toMatch(/html:has\(\.sitio\) \{ scroll-behavior: smooth; \}/);
    expect(siteCss).toMatch(/prefers-reduced-motion: reduce\) \{\s*html:has\(\.sitio\) \{ scroll-behavior: auto; \}/);
  });

  it("hay dos vitrinas, Destacados y Novedades, cada producto con su foto y su texto", () => {
    const html = render({});
    expect(html).toContain('<div class="vitrina" role="group" aria-roledescription="carrusel" aria-label="Productos destacados">');
    expect(html).toContain('<div class="vitrina vitrina--panel" role="group" aria-roledescription="carrusel" aria-label="Novedades">');
    expect(html.indexOf('aria-label="Productos destacados"')).toBeLessThan(html.indexOf('aria-label="Novedades"'));
    expect(html.indexOf('aria-label="Novedades"')).toBeLessThan(html.indexOf('id="precios"'));
    for (const product of SHOWCASE_PRODUCTS) {
      expect(html).toContain(`src="/productos/${product.slug}.webp" alt="${product.name} ${product.brand}"`);
      expect(html).toContain(`<p class="vitrina__marca">${product.brand}</p><h3 class="vitrina__nombre">${product.name}</h3><p class="vitrina__bio">${product.story}</p>`);
    }
  });

  it("sin el producto en la lista la vitrina no inventa precio y ofrece buscarlo", () => {
    const html = render({});
    const showcases = html.slice(html.indexOf('<div class="vitrina"'), html.indexOf('id="precios"'));
    expect(showcases).not.toMatch(/\$\s?\d/);
    expect(showcases).not.toContain("vitrina__oferta");
    expect(showcases.match(/Buscar en la lista de precios/g)).toHaveLength(SHOWCASE_PRODUCTS.length);
  });

  it("con el producto en la lista la vitrina muestra su precio y su stock de hoy", () => {
    const tofu = { presentation_id: "t1", product_id: "pt", product_name: "Tofu firme", brand_name: "Tofu Manía", category_name: "Refrigerados", presentation_name: "Paquete 300 g", sold_by_weight: false, price: 5200, availability: "ultimas" };
    const html = render({ products: groupProducts([tofu]) });
    expect(html).toContain('<p class="vitrina__oferta"><span class="precio vitrina__precio">$5.200</span><span class="vitrina__presentacion">Paquete 300 g</span><span class="vitrina__aviso">Últimas unidades</span></p>');
    expect(html.match(/vitrina__oferta/g)).toHaveLength(1);
    expect(html).toContain("Ver en la lista de precios");
  });

  it("cada vitrina arranca en su primer producto y sólo ese queda a la vista de un lector de pantalla", () => {
    const html = render({});
    expect(html.match(/class="vitrina__ficha vitrina__ficha--activa" aria-hidden="false"/g)).toHaveLength(2);
    expect(html.match(/class="vitrina__ficha vitrina__ficha--oculta" aria-hidden="true"/g)).toHaveLength(SHOWCASE_PRODUCTS.length - 2);
    expect(html).toContain(`Producto 1 de ${FEATURED_PRODUCTS.length}: ${FEATURED_PRODUCTS[0]!.name}`);
    expect(html).toContain(`Producto 1 de ${NEW_PRODUCTS.length}: ${NEW_PRODUCTS[0]!.name}`);
  });

  it("se puede cambiar de producto con flechas y con una miniatura por producto", () => {
    const html = render({});
    expect(html.match(/aria-label="Producto anterior"/g)).toHaveLength(2);
    expect(html.match(/aria-label="Producto siguiente"/g)).toHaveLength(2);
    expect(html.match(/class="vitrina__miniatura"/g)).toHaveLength(SHOWCASE_PRODUCTS.length);
    expect(html.match(/class="vitrina__miniatura" aria-label="[^"]+" aria-current="true"/g)).toHaveLength(2);
  });

  it("la portada trae las seis fotos del estallido, decorativas y con su archivo en public/portada", () => {
    const html = render({});
    const files = [...html.matchAll(/<img class="estallido__foto" src="\/portada\/([a-z-]+)\.webp" alt=""/g)].map((m) => m[1]!);
    expect(files).toEqual(BURST_ITEMS.map((item) => item.file));
    expect(files).toHaveLength(6);
    for (const file of files) expect(existsSync(join(root, `public/portada/${file}.webp`)), file).toBe(true);
    expect(html).toMatch(/<div class="portada__estallido" aria-hidden="true">/);
  });

  it("las fotos de las vitrinas están cargadas", () => {
    for (const product of SHOWCASE_PRODUCTS) {
      expect(existsSync(join(root, `public/productos/${product.slug}.webp`)), product.slug).toBe(true);
    }
  });

  it("los productos son su foto real: no se arman caras que no existen", () => {
    const html = render({});
    expect(html).not.toMatch(/caja__|-lado\.webp/);
    expect(html.match(/<img class="estallido__foto"/g)).toHaveLength(BURST_ITEMS.length);
    expect(siteCss).not.toMatch(/rotateY|preserve-3d/);
  });

  it("cada producto tiene sombra de apoyo y se mueve con el puntero según su profundidad", () => {
    const html = render({});
    expect(html.match(/<span class="estallido__apoyo"><\/span>/g)).toHaveLength(BURST_ITEMS.length);
    expect(new Set(BURST_ITEMS.map((item) => item.depth)).size).toBeGreaterThan(3);
    expect(siteCss).toMatch(/\.estallido__mueve \{[^}]*translate: calc\(var\(--px, 0\) \* var\(--fondo\)/);
  });

  it("el brote dibuja nervaduras curvas; las secundarias sólo en tamaño grande", () => {
    const html = render({});
    const hero = html.slice(html.indexOf('class="brote portada__brote"'), html.indexOf("</svg>", html.indexOf('class="brote portada__brote"')));
    const header = html.slice(html.indexOf('<svg class="brote"'), html.indexOf("</svg>", html.indexOf('<svg class="brote"')));
    expect(hero.match(/class="brote__vena"/g)).toHaveLength(2);
    expect(hero.match(/class="brote__vena brote__vena--central" d="M[\d. ]+C/g)).toHaveLength(2);
    expect(header).not.toMatch(/class="brote__vena"/);
    expect(header.match(/brote__vena--central/g)).toHaveLength(2);
  });
});

describe("portada en pantallas chicas o bajas", () => {
  const sheet = readFileSync("src/styles/storefront.css", "utf8");

  it("reparte los productos en dos franjas, tres arriba y tres abajo del texto", () => {
    expect(BURST_ITEMS.filter((item) => item.zone === "arriba")).toHaveLength(3);
    expect(BURST_ITEMS.filter((item) => item.zone === "abajo")).toHaveLength(3);
  });

  it("ningún producto queda centrado fuera del ancho de la pantalla", () => {
    for (const item of BURST_ITEMS) {
      expect(item.zoneAt).toBeGreaterThanOrEqual(12);
      expect(item.zoneAt).toBeLessThanOrEqual(88);
    }
  });

  it("las franjas son filas propias de la grilla: el texto va en la del medio", () => {
    expect(sheet).toMatch(/@media \(max-width: 1099px\), \(max-height: 719px\) \{[\s\S]*grid-template-rows: minmax\(var\(--zona\), 1fr\) auto minmax\(var\(--zona\), 1fr\)/);
    expect(sheet).toMatch(/\.estallido--arriba \{ grid-row: 1;/);
    expect(sheet).toMatch(/\.portada__texto \{ grid-row: 2;/);
    expect(sheet).toMatch(/\.estallido--abajo \{ grid-row: 3;/);
  });
});
