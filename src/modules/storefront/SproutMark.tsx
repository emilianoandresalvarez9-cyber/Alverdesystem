/**
 * Marca del sitio público: un brote de dos hojas que sale de la tierra. Dibujo propio, plano;
 * los colores salen de la paleta del sitio (storefront.css). Las nervaduras usan el color del
 * fondo, así el mismo dibujo funciona sobre el lima y sobre el verde oscuro.
 */
export function SproutMark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg className={["brote", className].filter(Boolean).join(" ")} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <path className="brote__tierra" d="M12 58a20 9.5 0 0 1 40 0z" />
      <path className="brote__tallo" d="M32 51C31.4 43.5 32 37 32.3 30" fill="none" strokeWidth="4.2" strokeLinecap="round" />
      <path className="brote__hoja brote__hoja--menor" d="M32.3 33C21 33.5 11.5 27 9 15.5 21 14 31 21 32.3 33z" />
      <path className="brote__hoja brote__hoja--mayor" d="M32.3 29.500C31.5 16.5 41 6.5 56.5 5.5 57.5 19.5 47.5 29.5 32.3 29.500z" />
      <path className="brote__vena" d="M29 29.500C24 26 18.5 21.5 14.5 18.500M35.5 26.500C41.5 21 47.5 15 52 10" fill="none" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}
