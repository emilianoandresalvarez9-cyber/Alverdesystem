import { useId, useRef, forwardRef } from "react";
import type { InputHTMLAttributes, ForwardedRef } from "react";
import { Icon, type IconName } from "./Icon";

export type TextFieldProps = InputHTMLAttributes<HTMLInputElement> & {
  /** Texto visible del campo. Obligatorio: ningún input sin etiqueta. */
  label: string;
  /** Ayuda breve mostrada bajo el campo. */
  help?: string;
  /** Mensaje de error; al estar presente marca el campo como inválido. */
  error?: string;
  /** Ícono dentro del campo, a la izquierda (barcode_scanner en el campo del lector, search en buscadores). */
  icon?: IconName;
  /** Unidad a la derecha: g, kg, %, días. */
  suffix?: string;
  /** Importes, pesos, porcentajes: alineado a la derecha. */
  numeric?: boolean;
  /** La etiqueta queda sólo para lectores de pantalla (el campo del lector en la caja). */
  hideLabel?: boolean;
};

/**
 * Campo del sistema: etiqueta arriba, entrada de 44 px, ayuda o error abajo.
 * `className` va al contenedor `.campo`.
 */
/**
 * Un importe o cantidad que ya trae un valor («1», «0») se reemplaza al escribir: al entrar al
 * campo se selecciona todo. Sin esto, tocar el campo y tipear 24 sobre un «1» dejaba 241.
 * Devuelve true si seleccionó, para que el clic que dio el foco no deshaga la selección.
 */
export function selectFilledValue(input: Pick<HTMLInputElement, "value" | "select">): boolean {
  if (input.value === "") return false;
  input.select();
  return true;
}

export const TextField = forwardRef<HTMLInputElement, TextFieldProps>(function TextField(
  { label, help, error, icon, suffix, numeric, hideLabel, id, className, onFocus, onMouseUp, ...rest },
  ref: ForwardedRef<HTMLInputElement>
) {
  const keepSelection = useRef(false);
  const autoId = useId();
  const inputId = id ?? autoId;
  const descriptionId = `${inputId}-desc`;
  const described = Boolean(help) || Boolean(error);
  return (
    <div className={["campo", error ? "campo--error" : "", className].filter(Boolean).join(" ")}>
      <label className={hideLabel ? "sr" : "campo__etiqueta"} htmlFor={inputId}>{label}</label>
      <div className={numeric ? "entrada entrada--cifra" : "entrada"}>
        {icon ? <Icon name={icon} /> : null}
        <input
          ref={ref}
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={described ? descriptionId : undefined}
          data-autofocus={rest.autoFocus ? "" : undefined}
          {...rest}
          onFocus={(event) => {
            if (numeric) keepSelection.current = selectFilledValue(event.currentTarget);
            onFocus?.(event);
          }}
          onMouseUp={(event) => {
            if (keepSelection.current) event.preventDefault();
            keepSelection.current = false;
            onMouseUp?.(event);
          }}
        />
        {suffix ? <span className="entrada__sufijo">{suffix}</span> : null}
      </div>
      {error ? (
        <p id={descriptionId} className="campo__ayuda" role="alert">
          <Icon name="error" size="s" />
          {error}
        </p>
      ) : help ? (
        <p id={descriptionId} className="campo__ayuda">{help}</p>
      ) : null}
    </div>
  );
});
