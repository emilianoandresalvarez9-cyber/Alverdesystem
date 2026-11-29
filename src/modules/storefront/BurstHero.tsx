import type { CSSProperties, ReactNode } from "react";
import { SproutMark } from "./SproutMark";

/**
 * Portada a pantalla completa: el eslogan en el medio y los productos del local que salen
 * disparados desde el centro, una sola vez al cargar, y quedan flotando alrededor.
 * Las fotos están en public/portada/ (recortadas, sin fondo). Todo el movimiento es CSS
 * (storefront.css) y se apaga con «reducir movimiento».
 */
type BurstItem = {
  file: string;
  /** Posición final respecto del centro: escritorio [x en vw, y en vh] y celular. */
  at: [number, number];
  atMobile: [number, number];
  /** Ancho en vw (escritorio) y en vw (celular). */
  width: number;
  widthMobile: number;
  turn: number;
};

export const BURST_ITEMS: readonly BurstItem[] = [
  { file: "franui", at: [33, -17], atMobile: [29, -33], width: 15, widthMobile: 30, turn: 9 },
  { file: "jugo-estancia-los-naranjos", at: [-37, -9], atMobile: [-34, -31], width: 6.5, widthMobile: 15, turn: -12 },
  { file: "tofu-tofu-mania", at: [-29, 27], atMobile: [-27, 35], width: 13, widthMobile: 30, turn: 7 },
  { file: "leche-de-almendras-pampa-vida", at: [25, 25], atMobile: [8, 37], width: 6, widthMobile: 14, turn: -8 },
  { file: "barra-integra-arandanos", at: [-19, -31], atMobile: [-4, -37], width: 5.5, widthMobile: 12, turn: 28 },
  { file: "barra-integra-mani-chocolate", at: [41, 12], atMobile: [36, 33], width: 5.5, widthMobile: 12, turn: -22 }
];

export function BurstHero({ sprout, title, children }: { sprout: boolean; title: string; children: ReactNode }) {
  return (
    <section className={sprout ? "portada portada--con-brote" : "portada"} aria-labelledby="sitio-titulo">
      <div className="portada__estallido" aria-hidden="true">
        {BURST_ITEMS.map((item, index) => (
          <span
            key={item.file}
            className="estallido"
            style={{
              "--x": `${item.at[0]}vw`, "--y": `${item.at[1]}vh`,
              "--xm": `${item.atMobile[0]}vw`, "--ym": `${item.atMobile[1]}vh`,
              "--ancho": `${item.width}vw`, "--ancho-m": `${item.widthMobile}vw`,
              "--giro": `${item.turn}deg`, "--orden": index
            } as CSSProperties}
          >
            <img className="estallido__foto" src={`/portada/${item.file}.webp`} alt="" decoding="async" />
          </span>
        ))}
      </div>
      <div className="portada__texto">
        {sprout && <SproutMark size={84} className="portada__brote" />}
        <h1 className="portada__titulo" id="sitio-titulo">{title}</h1>
        {children}
      </div>
    </section>
  );
}
