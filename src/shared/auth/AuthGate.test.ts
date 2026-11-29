import { describe, expect, it } from "vitest";
import { AuthRetryableFetchError, AuthApiError } from "@supabase/supabase-js";
import { offlineProfile } from "./AuthGate";

const cajera = { id: "u1", role: "employee" as const, active: true };

describe("sesión sin conexión", () => {
  it("con el token vencido y sin red sigue con el último perfil del equipo", () => {
    expect(offlineProfile(new AuthRetryableFetchError("Failed to fetch", 0), undefined, cajera, true)).toEqual(cajera);
    expect(offlineProfile(new Error("cualquiera"), undefined, cajera, false)).toEqual(cajera);
  });

  it("una sesión inválida con conexión manda al login", () => {
    expect(offlineProfile(new AuthApiError("Invalid Refresh Token", 400, "refresh_token_not_found"), undefined, cajera, true)).toBeNull();
  });

  it("sin perfil guardado, o sin permiso para la página, no deja pasar", () => {
    expect(offlineProfile(new AuthRetryableFetchError("Failed to fetch", 0), undefined, null, false)).toBeNull();
    expect(offlineProfile(new AuthRetryableFetchError("Failed to fetch", 0), "administrator", cajera, false)).toBeNull();
  });
});
