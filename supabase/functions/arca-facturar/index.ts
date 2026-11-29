// Función de servidor arca-facturar (Supabase Edge Functions, Deno).
//
// Toma las facturas pendientes y les pide el CAE a ARCA. La llaman el cron (cada pocos minutos,
// con el encabezado x-arca-cron) o una persona de administración desde la app (con su sesión).
//
// Secretos (Supabase → Edge Functions → Secrets), nunca en el repositorio:
//   ARCA_HOMO_CERT, ARCA_HOMO_KEY     certificado y clave privada de homologación (PEM)
//   ARCA_PROD_CERT, ARCA_PROD_KEY     los de producción
//   ARCA_CRON_SECRET                  lo que manda el cron en x-arca-cron
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (los pone Supabase)
import { createClient } from "npm:@supabase/supabase-js@2.49.1";
import forge from "npm:node-forge@1.3.1";
import { runInvoicing, type Environment, type InvoiceStore, type PendingInvoice } from "./run.ts";
import { signTra } from "./sign.ts";

const env = (name: string) => Deno.env.get(name) ?? "";
const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });

async function check<T>(promise: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await promise;
  if (error) throw new Error(error.message);
  return data;
}

const store: InvoiceStore = {
  takeLease: async (holder, seconds) => (await check(db.rpc("arca_take_lease", { p_holder: holder, p_seconds: seconds }))) === true,
  releaseLease: async (holder) => { await check(db.rpc("arca_release_lease", { p_holder: holder })); },
  pending: async (limit) => {
    const rows = await check(db.from("invoices")
      .select("id, environment, point_of_sale, voucher_type, voucher_number, total_amount, branch_id")
      .eq("status", "pending").order("created_at").limit(limit));
    const branches = [...new Set((rows ?? []).map((r) => r.branch_id as string))];
    const settings = branches.length === 0 ? [] : await check(db.from("fiscal_settings").select("branch_id, cuit").in("branch_id", branches));
    const cuitOf = new Map((settings ?? []).map((s) => [s.branch_id as string, s.cuit as string | null]));
    return (rows ?? []).flatMap((r): PendingInvoice[] => {
      const cuit = cuitOf.get(r.branch_id as string);
      if (!cuit) return [];
      return [{
        id: r.id as string, environment: r.environment as Environment, cuit,
        pointOfSale: Number(r.point_of_sale), voucherType: Number(r.voucher_type),
        voucherNumber: r.voucher_number == null ? null : Number(r.voucher_number), total: Number(r.total_amount)
      }];
    });
  },
  ticket: async (environment, cuit) => {
    const row = await check(db.from("arca_tickets").select("token, sign, expires_at").eq("environment", environment).eq("cuit", cuit).eq("service", "wsfe").maybeSingle());
    return row ? { token: row.token as string, sign: row.sign as string, expiresAt: new Date(row.expires_at as string) } : null;
  },
  saveTicket: async (environment, cuit, ticket) => {
    await check(db.from("arca_tickets").upsert({ environment, cuit, service: "wsfe", token: ticket.token, sign: ticket.sign, expires_at: ticket.expiresAt.toISOString() }));
  },
  reserveNumber: async (id, number) => (await check(db.rpc("arca_reserve_number", { p_invoice_id: id, p_number: number }))) === true,
  releaseNumber: async (id) => { await check(db.rpc("arca_release_number", { p_invoice_id: id })); },
  authorized: async (id, number, cae, due) => { await check(db.rpc("arca_mark_authorized", { p_invoice_id: id, p_number: number, p_cae: cae, p_cae_due: due })); },
  rejected: async (id, reason) => { await check(db.rpc("arca_mark_rejected", { p_invoice_id: id, p_error: reason })); },
  retry: async (id, reason) => { await check(db.rpc("arca_mark_retry", { p_invoice_id: id, p_error: reason })); }
};

async function soap(url: string, action: string, body: string): Promise<string> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "text/xml; charset=utf-8", SOAPAction: `"${action}"` },
    body,
    signal: AbortSignal.timeout(30_000)
  });
  // ARCA responde 500 con un soap:Fault legible: se devuelve igual para leer el motivo.
  return await response.text();
}

function credentials(environment: Environment) {
  const prefix = environment === "produccion" ? "ARCA_PROD" : "ARCA_HOMO";
  const certificatePem = env(`${prefix}_CERT`);
  const privateKeyPem = env(`${prefix}_KEY`);
  return certificatePem && privateKeyPem ? { certificatePem, privateKeyPem } : null;
}

/** El cron con su secreto, o una persona de administración activa con su sesión. */
async function allowed(request: Request): Promise<boolean> {
  const cron = env("ARCA_CRON_SECRET");
  if (cron && request.headers.get("x-arca-cron") === cron) return true;
  const token = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return false;
  const { data } = await db.auth.getUser(token);
  if (!data.user) return false;
  const { data: profile } = await db.from("profiles").select("role, active").eq("id", data.user.id).maybeSingle();
  return profile?.role === "administrator" && profile.active === true;
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return new Response("Usá POST.", { status: 405 });
  if (!(await allowed(request))) return new Response("Sin permiso.", { status: 403 });
  try {
    const summary = await runInvoicing({
      store, soap, credentials,
      sign: (tra, cert, key) => signTra(forge, tra, cert, key)
    });
    return Response.json(summary);
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
});
