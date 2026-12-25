import { useId } from "react";
import type { TextareaHTMLAttributes } from "react";

export type TextAreaFieldProps = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  /** Texto visible del campo. Obligatorio: ningún campo sin etiqueta. */
  label: string;
  /** Ayuda breve mostrada bajo el campo. */
  help?: string;
};

/** Campo de varios renglones, con el mismo aspecto que TextField. `className` va al contenedor `.campo`. */
export function TextAreaField({ label, help, id, className, ...rest }: TextAreaFieldProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const helpId = `${inputId}-desc`;
  return (
    <div className={["campo", className].filter(Boolean).join(" ")}>
      <label className="campo__etiqueta" htmlFor={inputId}>{label}</label>
      <div className="entrada entrada--texto">
        <textarea id={inputId} aria-describedby={help ? helpId : undefined} {...rest} />
      </div>
      {help ? <p id={helpId} className="campo__ayuda">{help}</p> : null}
    </div>
  );
}
