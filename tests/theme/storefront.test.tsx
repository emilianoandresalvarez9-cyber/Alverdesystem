import { describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import type { PriceListState } from "../../src/modules/storefront/usePriceList";
import { groupProducts } from "../../src/modules/storefront/priceList";
import { BURST_ITEMS } from "../../src/modules/storefront/BurstHero";
import { FEATURED_PRODUCTS } from "../../src/modules/storefront/shopInfo";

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

  it("cada presentación sale con su precio y su disponibilidad en palabras", () => {
    const html = render({ products: groupProducts(rows) });
    expect(html).toMatch(/Bolsa 250 g<\/span><span class="estado estado--exito">.*?Disponible<\/span><\/span><span class="precio">\$4\.000<\/span>/);
    expect(html).toMatch(/Granel<\/span><span class="estado estado--aviso">.*?Queda poco<\/span><\/span><span class="precio">\$14\.800\/kg<\/span>/);
    expect(html).toMatch(/<li class="apagada">.*?Paquete 500 g<\/span><span class="estado estado--neutro">Sin stock<\/span><\/span><span class="precio">\$3\.200,50<\/span>/);
    expect(html).toContain("2 productos");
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
    expect(html).toContain("Actualizado recién, sucursal Centro");
    expect(html).toMatch(/<span class="lista__titulo">Centro<\/span><span class="lista__meta">San Martín 100<\/span>/);
    expect(html).not.toMatch(/<span class="lista__titulo">Norte<\/span>/);
    expect(render({ products: groupProducts(rows), branches: [{ id: "b1", name: "Centro", address: null }] })).not.toContain("<select");
  });

  it("muestra horarios, teléfono y WhatsApp del local", () => {
    const html = render({ products: groupProducts(rows) });
    expect(html).toMatch(/<dt>Lunes a sábado<\/dt><dd>9 a 21 h<\/dd>/);
    expect(html).toMatch(/<dt>Domingos y feriados<\/dt><dd>9 a 14 h<\/dd>/);
    expect(html).toContain('href="tel:+5491168032383"');
    expect(html).toContain("+54 9 11 6803-2383");
    expect(html.match(/href="https:\/\/wa\.me\/5491168032383\?text=[^"]+" target="_blank" rel="noopener noreferrer"/g)).toHaveLength(2);
  });

  it("los destacados salen con ilustración y con el lugar para la foto, sin precio inventado", () => {
    const html = render({});
    for (const [name, brand, slug] of [
      ["Franuí", "Franuí", "franui"],
      ["Jugo de naranja", "Estancia Los Naranjos", "jugo-estancia-los-naranjos"],
      ["Tofu", "Tofu Manía", "tofu-tofu-mania"],
      ["Leche de almendras", "Pampa Vida", "leche-de-almendras-pampa-vida"]
    ]) {
      expect(html).toContain(`<h3 class="destacado__nombre">${name}</h3><p class="destacado__marca">${brand}</p>`);
      expect(html).toContain(`src="/productos/${slug}.webp" alt="${name} ${brand}"`);
    }
    expect(html.match(/<svg class="dibujo"/g)).toHaveLength(4);
    const featured = html.slice(html.indexOf('<ul class="destacados">'), html.indexOf("</ul>", html.indexOf('<ul class="destacados">')));
    expect(featured).not.toMatch(/\$\s?\d/);
  });

  it("la portada trae las seis fotos del estallido, decorativas y con su archivo en public/portada", () => {
    const html = render({});
    const files = [...html.matchAll(/<img class="(?:estallido__foto|caja__frente)" src="\/portada\/([a-z-]+)\.webp" alt=""/g)].map((m) => m[1]!);
    expect(files).toEqual(BURST_ITEMS.map((item) => item.file));
    expect(files).toHaveLength(6);
    for (const file of files) expect(existsSync(join(root, `public/portada/${file}.webp`)), file).toBe(true);
    expect(html).toMatch(/<div class="portada__estallido" aria-hidden="true">/);
  });

  it("las fotos de los destacados están cargadas", () => {
    for (const product of FEATURED_PRODUCTS) {
      expect(existsSync(join(root, `public/productos/${product.slug}.webp`)), product.slug).toBe(true);
    }
  });

  it("los productos con forma de caja se arman como prisma: frente, dos costados y tapa", () => {
    const html = render({});
    const boxes = BURST_ITEMS.filter((item) => item.shape === "caja");
    expect(boxes.map((item) => item.file)).toEqual(["tofu-tofu-mania", "leche-de-almendras-pampa-vida"]);
    expect(html.match(/<span class="caja__cuerpo">/g)).toHaveLength(boxes.length);
    for (const box of boxes) {
      expect(html).toContain(`<span class="caja__lado caja__lado--izq" style="background-image:url(/portada/${box.file}-lado.webp)"></span>`);
      expect(html).toContain(`<span class="caja__tapa"></span><img class="caja__frente" src="/portada/${box.file}.webp"`);
      expect(existsSync(join(root, `public/portada/${box.file}-lado.webp`)), box.file).toBe(true);
    }
    expect(siteCss).toMatch(/\.caja__cuerpo \{[^}]*transform-style: preserve-3d;[^}]*rotateY\(calc\(var\(--guinada\)/);
    expect(siteCss).toMatch(/\.caja__lado--der \{[^}]*rotateY\(90deg\)/);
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
