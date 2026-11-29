// Una corrida de facturación: toma las facturas pendientes y les pide el CAE a ARCA.
// Todo lo de afuera (base, red, firma, reloj) entra por parámetro para poder probarlo sin ARCA.
import { ArcaFault, buildTra, loginCmsEnvelope, parseLoginResponse, ticketIsFresh, type Ticket } from "./wsaa.ts";
import {
  describeMessages, lastAuthorizedRequest, parseLastAuthorized, parseQueryVoucher, parseRequestCae, queryVoucherRequest,
  requestCaeRequest, soapAction, type Auth
} from "./wsfe.ts";

export type Environment = "homologacion" | "produccion";

export const ENDPOINTS: Record<Environment, { wsaa: string; wsfe: string }> = {
  homologacion: {
    wsaa: "https://wsaahomo.afip.gov.ar/ws/services/LoginCms",
    wsfe: "https://wswhomo.afip.gov.ar/wsfev1/service.asmx"
  },
  produccion: {
    wsaa: "https://wsaa.afip.gov.ar/ws/services/LoginCms",
    wsfe: "https://servicios1.afip.gov.ar/wsfev1/service.asmx"
  }
};

export type PendingInvoice = {
  id: string;
  environment: Environment;
  cuit: string;
  pointOfSale: number;
  voucherType: number;
  voucherNumber: number | null;
  total: number;
};

export interface InvoiceStore {
  takeLease(holder: string, seconds: number): Promise<boolean>;
  releaseLease(holder: string): Promise<void>;
  pending(limit: number): Promise<PendingInvoice[]>;
  ticket(environment: Environment, cuit: string): Promise<Ticket | null>;
  saveTicket(environment: Environment, cuit: string, ticket: Ticket): Promise<void>;
  reserveNumber(id: string, number: number): Promise<boolean>;
  releaseNumber(id: string): Promise<void>;
  authorized(id: string, number: number, cae: string, caeDueDate: string): Promise<void>;
  rejected(id: string, reason: string): Promise<void>;
  retry(id: string, reason: string): Promise<void>;
}

/** POST de un sobre SOAP; devuelve el cuerpo de la respuesta (también si es un soap:Fault). */
export type SoapTransport = (url: string, action: string, body: string) => Promise<string>;

export type Credentials = (environment: Environment) => { certificatePem: string; privateKeyPem: string } | null;
export type Signer = (tra: string, certificatePem: string, privateKeyPem: string) => string;

export type RunDeps = {
  store: InvoiceStore;
  soap: SoapTransport;
  credentials: Credentials;
  sign: Signer;
  now?: () => Date;
  holder?: string;
  batch?: number;
};

export type RunSummary = { skipped?: "otra corrida en curso"; authorized: number; rejected: number; retried: number };

/** Falla del lado de ARCA o de la red: se reintenta. */
class Transient extends Error {}

export async function runInvoicing(deps: RunDeps): Promise<RunSummary> {
  const now = deps.now ?? (() => new Date());
  const holder = deps.holder ?? crypto.randomUUID();
  const summary: RunSummary = { authorized: 0, rejected: 0, retried: 0 };
  if (!(await deps.store.takeLease(holder, 300))) return { ...summary, skipped: "otra corrida en curso" };
  try {
    const tickets = new Map<string, Ticket>();
    for (const invoice of await deps.store.pending(deps.batch ?? 20)) {
      try {
        const auth = await authFor(deps, tickets, invoice, now());
        const outcome = await emit(deps, auth, invoice, now());
        summary[outcome] += 1;
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        if (error instanceof Transient) {
          await deps.store.retry(invoice.id, reason);
          summary.retried += 1;
        } else {
          await deps.store.rejected(invoice.id, reason);
          summary.rejected += 1;
        }
      }
    }
    return summary;
  } finally {
    await deps.store.releaseLease(holder);
  }
}

async function call(deps: RunDeps, url: string, action: string, body: string): Promise<string> {
  try {
    return await deps.soap(url, action, body);
  } catch (error) {
    throw new Transient(`Sin respuesta de ARCA: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function authFor(deps: RunDeps, cache: Map<string, Ticket>, invoice: PendingInvoice, now: Date): Promise<Auth> {
  const key = `${invoice.environment}:${invoice.cuit}`;
  let ticket = cache.get(key) ?? (await deps.store.ticket(invoice.environment, invoice.cuit));
  if (!ticketIsFresh(ticket, now)) {
    const credentials = deps.credentials(invoice.environment);
    if (!credentials) {
      throw new Transient(`Falta el certificado de ARCA de ${invoice.environment === "produccion" ? "producción" : "homologación"} en la función de servidor.`);
    }
    const cms = deps.sign(buildTra("wsfe", now), credentials.certificatePem, credentials.privateKeyPem);
    const response = await call(deps, ENDPOINTS[invoice.environment].wsaa, "", loginCmsEnvelope(cms));
    try {
      ticket = parseLoginResponse(response);
    } catch (error) {
      if (error instanceof ArcaFault) throw new Transient(`WSAA: ${error.message}`);
      throw error;
    }
    await deps.store.saveTicket(invoice.environment, invoice.cuit, ticket);
  }
  cache.set(key, ticket);
  return { token: ticket.token, sign: ticket.sign, cuit: invoice.cuit };
}

async function lastNumber(deps: RunDeps, auth: Auth, invoice: PendingInvoice): Promise<number> {
  const xml = await call(deps, ENDPOINTS[invoice.environment].wsfe, soapAction("FECompUltimoAutorizado"),
    lastAuthorizedRequest(auth, invoice.pointOfSale, invoice.voucherType));
  const parsed = parseLastAuthorized(xml);
  if ("errors" in parsed) throw new Transient(`Último número: ${describeMessages(parsed.errors)}`);
  return parsed.number;
}

async function emit(deps: RunDeps, auth: Auth, invoice: PendingInvoice, now: Date): Promise<"authorized" | "rejected"> {
  const wsfe = ENDPOINTS[invoice.environment].wsfe;
  let number = invoice.voucherNumber;

  // Una corrida anterior reservó este número y no supo cómo terminó: primero se pregunta a ARCA.
  if (number !== null) {
    const found = parseQueryVoucher(await call(deps, wsfe, soapAction("FECompConsultar"),
      queryVoucherRequest(auth, invoice.pointOfSale, invoice.voucherType, number)));
    if (found.kind === "error") throw new Transient(`Consulta del comprobante ${number}: ${describeMessages(found.errors)}`);
    if (found.kind === "found" && Math.abs(found.total - invoice.total) < 0.01) {
      await deps.store.authorized(invoice.id, number, found.cae, found.caeDueDate);
      return "authorized";
    }
    // No llegó (o ese número es de otro comprobante): se usa sólo si sigue siendo el siguiente.
    if (found.kind === "found" || (await lastNumber(deps, auth, invoice)) !== number - 1) {
      await deps.store.releaseNumber(invoice.id);
      number = null;
    }
  }

  if (number === null) {
    number = (await lastNumber(deps, auth, invoice)) + 1;
    if (!(await deps.store.reserveNumber(invoice.id, number))) {
      throw new Transient("No se pudo reservar el número: la factura cambió mientras se procesaba.");
    }
  }

  const body = requestCaeRequest(auth, {
    pointOfSale: invoice.pointOfSale, voucherType: invoice.voucherType, number, date: now, total: invoice.total
  });
  const result = parseRequestCae(await call(deps, wsfe, soapAction("FECAESolicitar"), body));
  if (result.kind === "authorized") {
    await deps.store.authorized(invoice.id, number, result.cae, result.caeDueDate);
    return "authorized";
  }
  await deps.store.rejected(invoice.id, describeMessages(result.reasons));
  return "rejected";
}
