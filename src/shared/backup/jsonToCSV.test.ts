import { describe, expect, it } from "vitest";
import { jsonToCSV, localTimestamp } from "./export";

describe("jsonToCSV (RF-43, C-02): CSV que Excel en español abre en columnas", () => {
  const csv = jsonToCSV([
    { id: 1, name: "Almacén \"El Brote\"", price: 1500.5, note: null, tags: ["a", "b"] },
    { id: 2, name: "Yerba; con punto y coma", price: 0, note: "línea 1\nlínea 2", tags: null }
  ]);

  it("empieza con la marca BOM, para que los acentos se lean como UTF-8", () => {
    expect(csv.charCodeAt(0)).toBe(0xfeff);
  });

  it("separa columnas con punto y coma y filas con CRLF", () => {
    const lines = csv.slice(1).split("\r\n");
    expect(lines[0]).toBe('"id";"name";"price";"note";"tags"');
    expect(lines).toHaveLength(3); // el salto de línea dentro de una celda (\n) no parte la fila
    expect(lines[0]).not.toContain(",");
  });

  it("escapa comillas, conserva el punto y coma dentro de la celda y deja vacíos los nulos", () => {
    const body = csv.slice(1);
    expect(body).toContain('"1";"Almacén ""El Brote""";"1500,5";"";"[""a"",""b""]"');
    expect(body).toContain('"2";"Yerba; con punto y coma";"0";"línea 1\nlínea 2";""');
  });

  it("sin filas devuelve vacío", () => {
    expect(jsonToCSV([])).toBe("");
  });
});

describe("jsonToCSV: fechas y códigos que Excel no arruina", () => {
  it("pasa las fechas de UTC a la hora del equipo", () => {
    const iso = "2026-11-29T05:05:59.284+00:00";
    const date = new Date(iso);
    const pad = (n: number) => String(n).padStart(2, "0");
    const expected = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
    expect(localTimestamp(iso)).toBe(expected);
    expect(jsonToCSV([{ occurred_at: iso }])).toContain(`"${expected}"`);
  });

  it("deja igual lo que no es una fecha con hora", () => {
    expect(localTimestamp("2026-12-08")).toBe("2026-12-08");
    expect(localTimestamp("Yerba orgánica")).toBe("Yerba orgánica");
  });

  it("escribe los códigos como texto para que no pierdan ceros ni se vean como 7,79E+12", () => {
    const csv = jsonToCSV([{ manufacturer_barcode: "0779000000027", supplier_product_code: "00123", name: "Jugo" }]);
    expect(csv).toContain('"=""0779000000027""";"=""00123""";"Jugo"');
  });

  it("un código vacío queda vacío", () => {
    expect(jsonToCSV([{ internal_barcode: "" }])).toContain('\r\n""');
  });
});

describe("jsonToCSV: lo que Excel en español leería mal", () => {
  it("los decimales van con coma", () => {
    expect(jsonToCSV([{ price: 1234.5, qty: -2 }])).toContain('"1234,5";"-2"');
  });

  it("el teléfono va como texto para no perder el 0", () => {
    expect(jsonToCSV([{ phone: "01168032383" }])).toContain('"=""01168032383"""');
  });

  it("un texto que empieza como fórmula no se ejecuta", () => {
    const csv = jsonToCSV([{ name: "=HYPERLINK(\"http://x\")", note: "@SUM(A1)", other: "-5 kg" }]);
    expect(csv).toContain('"\'=HYPERLINK(""http://x"")"');
    expect(csv).toContain('"\'@SUM(A1)"');
    expect(csv).toContain('"\'-5 kg"');
  });

  it("un código con comillas no arma una fórmula distinta", () => {
    expect(jsonToCSV([{ barcode: '1"&"2' }])).toContain('"=""1&2"""');
  });
});
