import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { FEATURED_PRODUCTS, SHOWCASE_PRODUCTS, OPENING_HOURS, PHONE_DISPLAY, featuredPhotoSrc, phoneDigits, telHref, whatsappHref } from "./shopInfo";

describe("datos del local en el sitio público", () => {
  it("el teléfono se convierte a dígitos con código de país para tel: y WhatsApp", () => {
    expect(PHONE_DISPLAY).toBe("+54 9 11 6803-2383");
    expect(phoneDigits(PHONE_DISPLAY)).toBe("5491168032383");
    expect(telHref()).toBe("tel:+5491168032383");
  });

  it("el enlace de WhatsApp lleva el mensaje codificado", () => {
    expect(whatsappHref("Hola, ¿tienen tofu?")).toBe("https://wa.me/5491168032383?text=Hola%2C%20%C2%BFtienen%20tofu%3F");
  });

  it("horarios: lunes a sábado de 9 a 21, domingos y feriados de 9 a 14", () => {
    expect(OPENING_HOURS).toEqual([
      { days: "Lunes a sábado", hours: "9 a 21 h" },
      { days: "Domingos y feriados", hours: "9 a 14 h" }
    ]);
  });

  it("cada producto de vitrina tiene nombre de foto único, y el instructivo de fotos los nombra a todos", () => {
    const slugs = SHOWCASE_PRODUCTS.map((p) => p.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(featuredPhotoSrc(FEATURED_PRODUCTS[0]!)).toBe("/productos/franui.webp");
    const readmePath = join(process.cwd(), "public/productos/LEEME.txt");
    expect(existsSync(readmePath)).toBe(true);
    const readme = readFileSync(readmePath, "utf8");
    for (const slug of slugs) expect(readme).toContain(`${slug}.webp`);
  });
});
