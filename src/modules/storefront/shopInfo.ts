// Datos del local que muestra el sitio público. Los pasó el dueño el 28/11/2026; para cambiarlos
// se edita este archivo. No vienen de la base.

export type OpeningHours = { days: string; hours: string };

/** Horario de atención. Los feriados van con el horario de domingo. */
export const OPENING_HOURS: readonly OpeningHours[] = [
  { days: "Lunes a sábado", hours: "9 a 21 h" },
  { days: "Domingos y feriados", hours: "9 a 14 h" }
];

/** Celular del local, como se lee. */
export const PHONE_DISPLAY = "+54 9 11 6803-2383";

/** Sólo los dígitos, con código de país: es el formato de `tel:` y de wa.me. */
export function phoneDigits(display: string): string {
  return display.replace(/\D/g, "");
}

export function telHref(display: string = PHONE_DISPLAY): string {
  return `tel:+${phoneDigits(display)}`;
}

/** Enlace para abrir WhatsApp con un mensaje ya escrito. */
export function whatsappHref(message: string, display: string = PHONE_DISPLAY): string {
  return `https://wa.me/${phoneDigits(display)}?text=${encodeURIComponent(message)}`;
}

export const WHATSAPP_GREETING = "Hola, Alverde. Quería hacer una consulta.";

export type FeaturedArt = "bombones" | "jugo" | "tofu" | "bebida-vegetal";

export type FeaturedProduct = {
  /** Nombre del archivo de foto en /productos/<slug>.webp (ver public/productos/LEEME.txt). */
  slug: string;
  name: string;
  brand: string;
  description: string;
  /** Ilustración que se muestra mientras no haya foto. */
  art: FeaturedArt;
};

/** Algunos de los productos que el local trabaja. El precio y el stock están en la lista. */
export const FEATURED_PRODUCTS: readonly FeaturedProduct[] = [
  { slug: "franui", name: "Franuí", brand: "Franuí", description: "Frambuesas bañadas en chocolate.", art: "bombones" },
  { slug: "jugo-estancia-los-naranjos", name: "Jugo de naranja", brand: "Estancia Los Naranjos", description: "Jugo exprimido.", art: "jugo" },
  { slug: "tofu-tofu-mania", name: "Tofu", brand: "Tofu Manía", description: "Tofu para la cocina de todos los días.", art: "tofu" },
  { slug: "leche-de-almendras-pampa-vida", name: "Leche de almendras", brand: "Pampa Vida", description: "Bebida vegetal de almendras.", art: "bebida-vegetal" }
];

export function featuredPhotoSrc(product: Pick<FeaturedProduct, "slug">): string {
  return `/productos/${product.slug}.webp`;
}
