import type { FeaturedArt } from "./shopInfo";

/**
 * Ilustraciones de los destacados mientras no haya foto. Dibujos propios y genéricos: no copian
 * envases ni logos. Colores de la paleta del sitio (storefront.css).
 */
export function ProductArt({ kind }: { kind: FeaturedArt }) {
  return (
    <svg className="dibujo" viewBox="0 0 120 120" aria-hidden="true" focusable="false">
      {kind === "bombones" && (
        <g className="dibujo__mueve">
          <circle className="dibujo__chocolate" cx="42" cy="74" r="24" />
          <circle className="dibujo__chocolate" cx="80" cy="66" r="20" />
          <path className="dibujo__frambuesa" d="M26 66a16 16 0 0 1 32 0c-5 6-27 6-32 0z" />
          <path className="dibujo__brillo" d="M30 60c3-6 9-9 15-8" fill="none" strokeWidth="3" strokeLinecap="round" />
          <path className="dibujo__brillo" d="M69 54c3-4 8-6 13-5" fill="none" strokeWidth="3" strokeLinecap="round" />
          <path className="dibujo__hoja" d="M78 44c0-9 7-14 16-14 0 9-7 14-16 14z" />
        </g>
      )}
      {kind === "jugo" && (
        <g className="dibujo__mueve">
          <rect className="dibujo__hoja" x="50" y="14" width="20" height="10" rx="3" />
          <path className="dibujo__vidrio" d="M52 24h16v8c8 4 12 10 12 18v46c0 6-4 10-10 10H50c-6 0-10-4-10-10V50c0-8 4-14 12-18z" />
          <path className="dibujo__naranja" d="M40 58h40v38c0 6-4 10-10 10H50c-6 0-10-4-10-10z" />
          <circle className="dibujo__crema" cx="60" cy="80" r="12" />
          <circle className="dibujo__pulpa" cx="60" cy="80" r="8" />
          <path className="dibujo__brillo" d="M47 44v44" fill="none" strokeWidth="3" strokeLinecap="round" />
        </g>
      )}
      {kind === "tofu" && (
        <g className="dibujo__mueve">
          <path className="dibujo__sombra" d="M24 78l36 16 36-16v8L60 102 24 86z" />
          <path className="dibujo__crema" d="M24 50l36-16 36 16v28L60 94 24 78z" />
          <path className="dibujo__linea" d="M24 50l36 16 36-16M60 66v28" fill="none" strokeWidth="2.5" strokeLinejoin="round" />
          <path className="dibujo__hoja" d="M60 34c0-10 8-16 18-16 0 10-8 16-18 16z" />
          <path className="dibujo__hoja dibujo__hoja--clara" d="M60 34c-9 0-15-6-16-14 9 0 15 6 16 14z" />
        </g>
      )}
      {kind === "bebida-vegetal" && (
        <g className="dibujo__mueve">
          <path className="dibujo__crema" d="M40 40l8-18h24l8 18v60c0 4-3 6-6 6H46c-3 0-6-2-6-6z" />
          <path className="dibujo__linea" d="M40 40h40M48 22l-2 18M72 22l2 18" fill="none" strokeWidth="2.5" strokeLinejoin="round" />
          <rect className="dibujo__hoja" x="55" y="14" width="10" height="9" rx="2" />
          <path className="dibujo__almendra" d="M60 56c9 6 12 17 0 30-12-13-9-24 0-30z" />
          <path className="dibujo__brillo" d="M60 62c-3 6-3 12 0 18" fill="none" strokeWidth="2" strokeLinecap="round" />
        </g>
      )}
    </svg>
  );
}
