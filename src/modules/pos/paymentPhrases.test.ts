import { describe, expect, it } from "vitest";
import { PAYMENT_METHODS, PAYMENT_PHRASES } from "./types";

describe("PAYMENT_PHRASES", () => {
  it("cada medio de pago tiene su frase para el aviso de venta guardada", () => {
    for (const method of PAYMENT_METHODS) expect(PAYMENT_PHRASES[method]).toBeTruthy();
  });

  it("QR va en mayúsculas y la transferencia con «por»", () => {
    expect(PAYMENT_PHRASES.qr).toBe("con QR");
    expect(PAYMENT_PHRASES.transfer).toBe("por transferencia");
    expect(PAYMENT_PHRASES.cash).toBe("en efectivo");
  });
});
