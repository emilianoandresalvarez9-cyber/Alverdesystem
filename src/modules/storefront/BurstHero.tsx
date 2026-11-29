import type { CSSProperties, PointerEvent, ReactNode } from "react";
import { SproutMark } from "./SproutMark";

/**
 * Portada a pantalla completa: el eslogan en el medio y los productos del local que salen
 * disparados desde el centro, una sola vez al cargar, y quedan flotando alrededor.
 *
 * Cada producto es su foto real, sin caras inventadas: la profundidad sale de la sombra de
 * contacto, la sombra de apoyo y de que se desplazan con el puntero según qué tan cerca están
 * (paralaje). Se probó armar el cartón y el tofu como cajas 3D con costados de color y se
 * descartó: sin fotos reales de esas caras se notaba artificial. Si hay fotos de costado, el
 * volumen real se arma con ellas.
 *
 * Las fotos están en public/portada/ (recortadas, sin fondo). El movimiento es CSS
 * (storefront.css) y se apaga con «reducir movimiento».
 */
type BurstItem = {
  file: string;
  /** Pantalla grande: posición final respecto del centro [x en vw, y en vh] y ancho en vw. */
  at: [number, number];
  width: number;
  /**
   * Celular, tablet y ventanas bajas: el producto va en una franja arriba o abajo del texto,
   * nunca encima. `zoneAt` es dónde cae su centro (% del ancho) y `zoneHeight` su alto como
   * fracción del alto de la franja.
   */
  zone: "arriba" | "abajo";
  zoneAt: number;
  zoneHeight: number;
  /** Giro en el plano de la pantalla, en grados. */
  turn: number;
  /** Cuánto se mueve con el puntero: más alto = más cerca. */
  depth: number;
};

export const BURST_ITEMS: readonly BurstItem[] = [
  { file: "franui", at: [33, -17], width: 15, zone: "arriba", zoneAt: 78, zoneHeight: 0.82, turn: 9, depth: 26 },
  { file: "jugo-estancia-los-naranjos", at: [-37, -9], width: 6.5, zone: "arriba", zoneAt: 15, zoneHeight: 1.02, turn: -12, depth: 18 },
  { file: "tofu-tofu-mania", at: [-29, 27], width: 13, zone: "abajo", zoneAt: 21, zoneHeight: 0.7, turn: 7, depth: 30 },
  { file: "leche-de-almendras-pampa-vida", at: [25, 25], width: 7.5, zone: "abajo", zoneAt: 54, zoneHeight: 1.02, turn: -8, depth: 22 },
  { file: "barra-integra-arandanos", at: [-19, -31], width: 5.5, zone: "arriba", zoneAt: 43, zoneHeight: 0.92, turn: 28, depth: 12 },
  { file: "barra-integra-mani-chocolate", at: [41, 12], width: 5.5, zone: "abajo", zoneAt: 84, zoneHeight: 0.92, turn: -22, depth: 34 }
];

/** Guarda la posición del puntero (-1 a 1) en variables CSS; no vuelve a dibujar el componente. */
function trackPointer(event: PointerEvent<HTMLElement>) {
  if (event.pointerType === "touch") return;
  const box = event.currentTarget.getBoundingClientRect();
  event.currentTarget.style.setProperty("--px", (((event.clientX - box.left) / box.width) * 2 - 1).toFixed(3));
  event.currentTarget.style.setProperty("--py", (((event.clientY - box.top) / box.height) * 2 - 1).toFixed(3));
}

export function BurstHero({ sprout, title, children }: { sprout: boolean; title: string; children: ReactNode }) {
  return (
    <section className={sprout ? "portada portada--con-brote" : "portada"} aria-labelledby="sitio-titulo" onPointerMove={trackPointer}>
      <div className="portada__estallido" aria-hidden="true">
        {BURST_ITEMS.map((item, index) => (
          <span
            key={item.file}
            className={`estallido estallido--${item.zone}`}
            style={{
              "--x": `${item.at[0]}vw`, "--y": `${item.at[1]}vh`, "--ancho": `${item.width}vw`,
              "--zx": item.zoneAt, "--zalto": item.zoneHeight,
              "--giro": `${item.turn}deg`, "--orden": index, "--fondo": item.depth
            } as CSSProperties}
          >
            <span className="estallido__mueve">
              <span className="estallido__apoyo" />
              <img className="estallido__foto" src={`/portada/${item.file}.webp`} alt="" decoding="async" />
            </span>
          </span>
        ))}
      </div>
      <div className="portada__texto">
        {sprout && <SproutMark size={96} className="portada__brote" />}
        <h1 className="portada__titulo" id="sitio-titulo">{title}</h1>
        {children}
      </div>
    </section>
  );
}
