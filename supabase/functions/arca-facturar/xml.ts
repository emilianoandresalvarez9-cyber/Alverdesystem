// XML mínimo para los servicios SOAP de ARCA. Las funciones de servidor de Supabase corren en
// Deno, que no trae DOMParser: alcanza con leer etiquetas conocidas sin importar el prefijo.

export function escapeXml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

export function unescapeXml(text: string): string {
  return text
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/&amp;/g, "&");
}

const prefixed = (name: string) => `(?:[A-Za-z_][\\w.-]*:)?${name}`;

/** Contenido de cada aparición de <name>…</name> (con o sin prefijo de espacio de nombres). */
export function tags(xml: string, name: string): string[] {
  const pattern = new RegExp(`<${prefixed(name)}(?:\\s[^>]*)?>([\\s\\S]*?)</${prefixed(name)}>`, "g");
  return [...xml.matchAll(pattern)].map((m) => m[1] ?? "");
}

/** Contenido de la primera <name>…</name>, o null. */
export function tag(xml: string, name: string): string | null {
  return tags(xml, name)[0] ?? null;
}

/** Texto de la primera <name>, sin espacios alrededor y con las entidades resueltas. */
export function text(xml: string, name: string): string | null {
  const found = tag(xml, name);
  return found === null ? null : unescapeXml(found.trim());
}
