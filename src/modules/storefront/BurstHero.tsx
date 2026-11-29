import type { CSSProperties, PointerEvent, ReactNode } from "react";
import { SproutMark } from "./SproutMark";

/**
 * Portada a pantalla completa: el eslogan en el medio y los productos del local que salen
 * disparados desde el centro, una sola vez al cargar, y quedan flotando alrededor.
 *
 * Para que no parezcan fotos pegadas, cada producto tiene volumen según su forma:
 *  - "caja": un prisma de verdad en CSS 3D (frente = la foto; costados y tapa armados con los
 *    colores del borde de la foto). Cartón de leche, paquete de tofu.
 *  - "plano": un envoltorio chato que se inclina en 3D. Barras.
 *  - "redondo": envases redondos (botella, pote); sombra de contacto y de apoyo, e inclinación leve.
 * Además, todos se desplazan un poco con el puntero según su profundidad (paralaje).
 *
 * Las fotos están en public/portada/ (recortadas, sin fondo). El movimiento es CSS
 * (storefront.css) y se apaga con «reducir movimiento».
 */
type BurstItem = {
  file: string;
  shape: "caja" | "plano" | "redondo";
  /** Posición final respecto del centro: [x en vw, y en vh], escritorio y celular. */
  at: [number, number];
  atMobile: [number, number];
  /** Ancho en vw, escritorio y celular. */
  width: number;
  widthMobile: number;
  /** Giro en el plano de la pantalla, en grados. */
  turn: number;
  /** Cuánto se mueve con el puntero: más alto = más cerca. */
  depth: number;
  /** Sólo "caja": fondo del prisma respecto de su ancho, dónde empieza el cuerpo y color de la tapa. */
  box?: { deep: number; shoulder: string; top: string; yaw: number };
};

export const BURST_ITEMS: readonly BurstItem[] = [
  { file: "franui", shape: "redondo", at: [33, -17], atMobile: [29, -33], width: 15, widthMobile: 30, turn: 9, depth: 26 },
  { file: "jugo-estancia-los-naranjos", shape: "redondo", at: [-37, -9], atMobile: [-34, -31], width: 6.5, widthMobile: 15, turn: -12, depth: 18 },
  { file: "tofu-tofu-mania", shape: "caja", at: [-29, 27], atMobile: [-27, 35], width: 12, widthMobile: 28, turn: 7, depth: 30,
    box: { deep: 0.2, shoulder: "3.5%", top: "#f4f3f4", yaw: 30 } },
  { file: "leche-de-almendras-pampa-vida", shape: "caja", at: [25, 25], atMobile: [8, 37], width: 5.2, widthMobile: 12, turn: -8, depth: 22,
    box: { deep: 0.85, shoulder: "6.9%", top: "#dce5cd", yaw: -32 } },
  { file: "barra-integra-arandanos", shape: "plano", at: [-19, -31], atMobile: [-4, -37], width: 5.5, widthMobile: 12, turn: 28, depth: 12 },
  { file: "barra-integra-mani-chocolate", shape: "plano", at: [41, 12], atMobile: [36, 33], width: 5.5, widthMobile: 12, turn: -22, depth: 34 }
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
        {BURST_ITEMS.map((item, index) => {
          const src = `/portada/${item.file}.webp`;
          return (
            <span
              key={item.file}
              className={`estallido estallido--${item.shape}`}
              style={{
                "--x": `${item.at[0]}vw`, "--y": `${item.at[1]}vh`,
                "--xm": `${item.atMobile[0]}vw`, "--ym": `${item.atMobile[1]}vh`,
                "--ancho": `${item.width}vw`, "--ancho-m": `${item.widthMobile}vw`,
                "--giro": `${item.turn}deg`, "--orden": index, "--fondo": item.depth,
                ...(item.box ? { "--prof": item.box.deep, "--hombro": item.box.shoulder, "--tapa": item.box.top, "--guinada": `${item.box.yaw}deg` } : {})
              } as CSSProperties}
            >
              <span className="estallido__mueve">
                <span className="estallido__apoyo" />
                {item.shape === "caja" ? (
                  <span className="caja">
                    <span className="caja__cuerpo">
                      <span className="caja__lado caja__lado--izq" style={{ backgroundImage: `url(/portada/${item.file}-lado.webp)` }} />
                      <span className="caja__lado caja__lado--der" style={{ backgroundImage: `url(/portada/${item.file}-lado.webp)` }} />
                      <span className="caja__tapa" />
                      <img className="caja__frente" src={src} alt="" decoding="async" />
                    </span>
                  </span>
                ) : (
                  <span className="estallido__envase">
                    <img className="estallido__foto" src={src} alt="" decoding="async" />
                  </span>
                )}
              </span>
            </span>
          );
        })}
      </div>
      <div className="portada__texto">
        {sprout && <SproutMark size={96} className="portada__brote" />}
        <h1 className="portada__titulo" id="sitio-titulo">{title}</h1>
        {children}
      </div>
    </section>
  );
}
