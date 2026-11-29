/**
 * Marca del sitio público: un brote de dos hojas que sale de la tierra. Dibujo propio, de estilo
 * ilustración: cada hoja tiene una mitad clara y otra en sombra a los lados de la nervadura
 * central, nervaduras secundarias curvas y contorno irregular. Los colores salen de la paleta del
 * sitio (storefront.css). `detail` dibuja las nervaduras secundarias y las piedritas: se apaga
 * solo en tamaños chicos, donde ensucian.
 */
export function SproutMark({ size = 32, className, detail = size >= 56 }: { size?: number; className?: string; detail?: boolean }) {
  return (
    <svg className={["brote", className].filter(Boolean).join(" ")} width={size} height={size} viewBox="0 0 96 96" aria-hidden="true" focusable="false">
      <path className="brote__tierra" d="M18 86C20 77 32 72.5 48 72.5 64 72.5 76 77 78 86Z" />
      <path className="brote__tierra-sombra" d="M18 86C24 83.6 34 82.6 48 82.6 62 82.6 72 83.6 78 86Z" />
      {detail && <path className="brote__piedra" d="M33 79.4a1.4 1.4 0 1 0 2.8 0 1.4 1.4 0 1 0-2.8 0M57 77.6a1.2 1.2 0 1 0 2.4 0 1.2 1.2 0 1 0-2.4 0M41.2 76a1 1 0 1 0 2 0 1 1 0 1 0-2 0M65 80.8a1.1 1.1 0 1 0 2.2 0 1.1 1.1 0 1 0-2.2 0" />}

      <path className="brote__tallo" d="M45.4 77C45 68 46.4 58.5 46.6 47.4L49.8 46.6C50 57.5 50.4 68 50.9 77Z" />

      <g className="brote__hoja">
        <path className="brote__luz" d="M47 50C39 45 30.5 38.5 23.5 32.5 20 29.6 16.8 27.4 14 26 24.5 24.5 34 27.5 40.5 34 44.5 38 46.8 43.5 47 50Z" />
        <path className="brote__sombra" d="M47 50C36 51 25.5 47 19.5 39.5 16.5 35.5 14.8 31 14 26 16.8 27.4 20 29.6 23.5 32.5 30.5 38.5 39 45 47 50Z" />
        <path className="brote__vena brote__vena--central" d="M46.2 49.4C39 45 30.5 38.5 23.5 32.5 20.4 29.9 17.6 27.9 15.2 26.6" />
        {detail && <path className="brote__vena" d="M39 43.5C39 39.5 37.5 36 35 33M31 37.5C30.5 34 29 31 26.5 28.8M38 44C34 45.5 30 45.5 26.5 44M30 38C26.5 39.2 23 38.6 20.2 37" />}
      </g>

      <g className="brote__hoja">
        <path className="brote__luz" d="M49 46C47.5 36 51 26.5 58.5 19.5 65 13.5 73.5 10.5 84 10 80 14 76 19 71 24.5 64 32 57.5 40.5 49 46Z" />
        <path className="brote__sombra" d="M49 46C57.5 40.5 64 32 71 24.5 76 19 80 14 84 10 84.6 19.5 82 28 76.5 34.5 70 42 60.5 46.2 49 46Z" />
        <path className="brote__vena brote__vena--central" d="M49.8 45.4C57.5 40.5 64 32 71 24.5 75.6 19.4 79.4 14.8 82.8 11.2" />
        {detail && <path className="brote__vena" d="M58 38.5C57 33.5 57.5 29 59.5 25M65.5 31C65 26.5 66.5 22 69.5 18.5M72.5 23C72.8 19.5 74.5 16.5 77.5 14M59.5 37.5C64 38.5 68.5 38 72.5 36M66.5 30C70.5 31 74.5 30 78 27.5M73.5 22C76.5 22.5 79.5 21.5 82 19.5" />}
      </g>
    </svg>
  );
}
