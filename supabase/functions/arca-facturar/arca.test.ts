import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import forge from "node-forge";
import { describe, expect, it } from "vitest";
import { signTra } from "./sign.ts";
import { buildTra, parseLoginResponse, ticketIsFresh } from "./wsaa.ts";
import {
  amount, arcaDate, parseLastAuthorized, parseQueryVoucher, parseRequestCae, requestCaeRequest
} from "./wsfe.ts";
import { runInvoicing, type InvoiceStore, type PendingInvoice } from "./run.ts";
import type { Ticket } from "./wsaa.ts";

const auth = { token: "tok", sign: "sig", cuit: "20123456786" };

describe("WSAA", () => {
  it("el pedido de ticket va para wsfe, con ventana de 10 minutos en hora argentina", () => {
    const tra = buildTra("wsfe", new Date("2026-11-29T15:00:00Z"));
    expect(tra).toContain("<service>wsfe</service>");
    expect(tra).toContain("<generationTime>2026-11-29T11:50:00-03:00</generationTime>");
    expect(tra).toContain("<expirationTime>2026-11-29T12:10:00-03:00</expirationTime>");
  });

  it("lee el ticket de la respuesta (viene escapado dentro de loginCmsReturn)", () => {
    const inner = `<?xml version="1.0"?><loginTicketResponse><header><expirationTime>2026-11-30T03:00:00.000-03:00</expirationTime></header><credentials><token>T0K</token><sign>S1G</sign></credentials></loginTicketResponse>`;
    const xml = `<soapenv:Envelope><soapenv:Body><loginCmsResponse><loginCmsReturn>${inner.replace(/</g, "&lt;").replace(/>/g, "&gt;")}</loginCmsReturn></loginCmsResponse></soapenv:Body></soapenv:Envelope>`;
    const ticket = parseLoginResponse(xml);
    expect(ticket).toEqual({ token: "T0K", sign: "S1G", expiresAt: new Date("2026-11-30T06:00:00.000Z") });
    expect(ticketIsFresh(ticket, new Date("2026-11-30T05:00:00Z"))).toBe(true);
    expect(ticketIsFresh(ticket, new Date("2026-11-30T05:55:00Z"))).toBe(false);
  });

  it("un soap:Fault de WSAA llega como error con su motivo", () => {
    const xml = `<soapenv:Envelope><soapenv:Body><soapenv:Fault><faultcode>ns1:coe.alreadyAuthenticated</faultcode><faultstring>El CEE ya posee un TA valido</faultstring></soapenv:Fault></soapenv:Body></soapenv:Envelope>`;
    expect(() => parseLoginResponse(xml)).toThrow("El CEE ya posee un TA valido");
  });

  it("firma el pedido en CMS con el certificado, y OpenSSL lo verifica", () => {
    const keys = forge.pki.rsa.generateKeyPair(1024);
    const cert = forge.pki.createCertificate();
    cert.publicKey = keys.publicKey;
    cert.serialNumber = "01";
    cert.validity.notBefore = new Date("2026-01-01");
    cert.validity.notAfter = new Date("2028-01-01");
    const attrs = [{ name: "commonName", value: "alverde-prueba" }, { type: "2.5.4.5", value: "CUIT 20123456786" }];
    cert.setSubject(attrs);
    cert.setIssuer(attrs);
    cert.sign(keys.privateKey, forge.md.sha256.create());
    const certPem = forge.pki.certificateToPem(cert);
    const tra = buildTra("wsfe", new Date("2026-11-29T15:00:00Z"));
    const cms = signTra(forge, tra, certPem, forge.pki.privateKeyToPem(keys.privateKey));

    const dir = mkdtempSync(join(tmpdir(), "arca-"));
    writeFileSync(join(dir, "tra.cms"), Buffer.from(cms, "base64"));
    writeFileSync(join(dir, "cert.pem"), certPem);
    let verified: string;
    try {
      verified = execFileSync("openssl", ["cms", "-verify", "-inform", "DER", "-in", join(dir, "tra.cms"), "-CAfile", join(dir, "cert.pem"), "-purpose", "any"],
        { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return; // sin OpenSSL en el equipo
      throw error;
    }
    expect(verified).toBe(tra);
  });
});

describe("WSFEv1", () => {
  it("Factura C a consumidor final: neto igual al total, sin IVA, en pesos", () => {
    const xml = requestCaeRequest(auth, { pointOfSale: 3, voucherType: 11, number: 13, date: new Date("2026-11-30T02:30:00Z"), total: 2400 });
    expect(xml).toContain("<ar:PtoVta>3</ar:PtoVta><ar:CbteTipo>11</ar:CbteTipo>");
    expect(xml).toContain("<ar:CbteDesde>13</ar:CbteDesde><ar:CbteHasta>13</ar:CbteHasta>");
    expect(xml).toContain("<ar:CbteFch>20261129</ar:CbteFch>");
    expect(xml).toContain("<ar:ImpTotal>2400.00</ar:ImpTotal><ar:ImpTotConc>0.00</ar:ImpTotConc><ar:ImpNeto>2400.00</ar:ImpNeto>");
    expect(xml).toContain("<ar:ImpIVA>0.00</ar:ImpIVA><ar:MonId>PES</ar:MonId>");
    expect(xml).toContain("<ar:DocTipo>99</ar:DocTipo><ar:DocNro>0</ar:DocNro>");
    expect(xml).toContain("<ar:CondicionIVAReceptorId>5</ar:CondicionIVAReceptorId>");
  });

  it("la Factura B todavía no se emite: falta el IVA de cada producto", () => {
    expect(() => requestCaeRequest(auth, { pointOfSale: 3, voucherType: 6, number: 1, date: new Date(), total: 100 })).toThrow(/Factura B/);
  });

  it("importes y fechas como los pide ARCA", () => {
    expect(amount(1234.5)).toBe("1234.50");
    expect(amount(0.1 + 0.2)).toBe("0.30");
    expect(arcaDate(new Date("2026-12-01T02:59:00Z"))).toBe("20261130");
    expect(arcaDate(new Date("2026-12-01T03:00:00Z"))).toBe("20261201");
  });

  it("lee el último número autorizado", () => {
    expect(parseLastAuthorized("<FECompUltimoAutorizadoResult><PtoVta>3</PtoVta><CbteTipo>11</CbteTipo><CbteNro>12</CbteNro></FECompUltimoAutorizadoResult>")).toEqual({ number: 12 });
  });

  it("CAE aprobado, y rechazo con sus observaciones", () => {
    const ok = `<FECAESolicitarResult><FeCabResp><Resultado>A</Resultado></FeCabResp><FeDetResp><FECAEDetResponse><Resultado>A</Resultado><CAE>75123456789012</CAE><CAEFchVto>20261209</CAEFchVto></FECAEDetResponse></FeDetResp></FECAESolicitarResult>`;
    expect(parseRequestCae(ok)).toEqual({ kind: "authorized", cae: "75123456789012", caeDueDate: "2026-12-09", observations: [] });
    const no = `<FECAESolicitarResult><FeCabResp><Resultado>R</Resultado></FeCabResp><FeDetResp><FECAEDetResponse><Resultado>R</Resultado><Observaciones><Obs><Code>10016</Code><Msg>Fecha fuera de rango</Msg></Obs></Observaciones></FECAEDetResponse></FeDetResp></FECAESolicitarResult>`;
    expect(parseRequestCae(no)).toEqual({ kind: "rejected", reasons: [{ code: "10016", message: "Fecha fuera de rango" }] });
  });

  it("consulta de comprobante: encontrado, o inexistente (602)", () => {
    expect(parseQueryVoucher("<ResultGet><ImpTotal>2400</ImpTotal><CodAutorizacion>75123456789012</CodAutorizacion><FchVto>20261209</FchVto></ResultGet>"))
      .toEqual({ kind: "found", cae: "75123456789012", caeDueDate: "2026-12-09", total: 2400 });
    expect(parseQueryVoucher("<Errors><Err><Code>602</Code><Msg>No existen datos</Msg></Err></Errors>")).toEqual({ kind: "missing" });
  });
});

/** ARCA de mentira: numera los comprobantes y puede perder una respuesta. */
function fakeArca(options: { lastNumber?: number; dropNextCaeResponse?: boolean; reject?: string } = {}) {
  const issued = new Map<number, { total: number; cae: string }>();
  let last = options.lastNumber ?? 0;
  let drop = options.dropNextCaeResponse ?? false;
  const calls: string[] = [];
  const soap = async (url: string, action: string, body: string) => {
    const method = action.split("/").pop() || "loginCms";
    calls.push(method);
    if (method === "loginCms") {
      const inner = `<loginTicketResponse><header><expirationTime>2026-11-30T03:00:00-03:00</expirationTime></header><credentials><token>T</token><sign>S</sign></credentials></loginTicketResponse>`;
      return `<loginCmsReturn>${inner.replace(/</g, "&lt;").replace(/>/g, "&gt;")}</loginCmsReturn>`;
    }
    if (method === "FECompUltimoAutorizado") return `<CbteNro>${last}</CbteNro>`;
    if (method === "FECompConsultar") {
      const n = Number(/<ar:CbteNro>(\d+)</.exec(body)![1]);
      const found = issued.get(n);
      return found
        ? `<ResultGet><ImpTotal>${found.total}</ImpTotal><CodAutorizacion>${found.cae}</CodAutorizacion><FchVto>20261209</FchVto></ResultGet>`
        : `<Errors><Err><Code>602</Code><Msg>No existen datos</Msg></Err></Errors>`;
    }
    const n = Number(/<ar:CbteDesde>(\d+)</.exec(body)![1]);
    const total = Number(/<ar:ImpTotal>([\d.]+)</.exec(body)![1]);
    if (options.reject) return `<FECAEDetResponse><Resultado>R</Resultado><Observaciones><Obs><Code>10015</Code><Msg>${options.reject}</Msg></Obs></Observaciones></FECAEDetResponse>`;
    if (n !== last + 1) return `<FECAEDetResponse><Resultado>R</Resultado><Observaciones><Obs><Code>10016</Code><Msg>Número no correlativo</Msg></Obs></Observaciones></FECAEDetResponse>`;
    last = n;
    const cae = String(75000000000000 + n);
    issued.set(n, { total, cae });
    if (drop) { drop = false; throw new Error("timeout"); }
    return `<FECAEDetResponse><Resultado>A</Resultado><CAE>${cae}</CAE><CAEFchVto>20261209</CAEFchVto></FECAEDetResponse>`;
  };
  return { soap, issued, calls };
}

function memoryStore(invoices: PendingInvoice[]) {
  const state = new Map(invoices.map((i) => [i.id, { ...i, status: "pending", cae: null as string | null, error: null as string | null, attempts: 0 }]));
  let lease: string | null = null;
  let saved: Ticket | null = null;
  const store: InvoiceStore = {
    takeLease: async (holder) => { if (lease && lease !== holder) return false; lease = holder; return true; },
    releaseLease: async () => { lease = null; },
    pending: async () => [...state.values()].filter((i) => i.status === "pending").map((i) => ({ ...i })),
    ticket: async () => saved,
    saveTicket: async (_e, _c, ticket) => { saved = ticket; },
    reserveNumber: async (id, number) => { const i = state.get(id)!; if (i.voucherNumber !== null) return false; i.voucherNumber = number; return true; },
    releaseNumber: async (id) => { state.get(id)!.voucherNumber = null; },
    authorized: async (id, number, cae) => { Object.assign(state.get(id)!, { status: "authorized", voucherNumber: number, cae, error: null }); },
    rejected: async (id, reason) => { Object.assign(state.get(id)!, { status: "rejected", voucherNumber: null, error: reason }); },
    retry: async (id, reason) => { const i = state.get(id)!; i.attempts += 1; i.error = reason; }
  };
  return { store, state, lock: (holder: string) => { lease = holder; } };
}

const invoice = (id: string, total: number, voucherNumber: number | null = null): PendingInvoice =>
  ({ id, environment: "homologacion", cuit: "20123456786", pointOfSale: 3, voucherType: 11, voucherNumber, total });

const deps = (store: InvoiceStore, soap: ReturnType<typeof fakeArca>["soap"]) => ({
  store, soap,
  credentials: () => ({ certificatePem: "cert", privateKeyPem: "key" }),
  sign: () => "CMS",
  now: () => new Date("2026-11-29T15:00:00Z"),
  holder: "prueba"
});

describe("corrida de facturación", () => {
  it("emite las pendientes con números correlativos y un solo ticket", async () => {
    const arca = fakeArca({ lastNumber: 12 });
    const { store, state } = memoryStore([invoice("a", 1500), invoice("b", 700)]);
    expect(await runInvoicing(deps(store, arca.soap))).toEqual({ authorized: 2, rejected: 0, retried: 0 });
    expect(state.get("a")).toMatchObject({ status: "authorized", voucherNumber: 13, cae: "75000000000013" });
    expect(state.get("b")).toMatchObject({ status: "authorized", voucherNumber: 14 });
    expect(arca.calls.filter((c) => c === "loginCms")).toHaveLength(1);
  });

  it("si se pierde la respuesta, la corrida siguiente encuentra el CAE en vez de facturar dos veces", async () => {
    const arca = fakeArca({ lastNumber: 12, dropNextCaeResponse: true });
    const { store, state } = memoryStore([invoice("a", 1500)]);
    expect(await runInvoicing(deps(store, arca.soap))).toEqual({ authorized: 0, rejected: 0, retried: 1 });
    expect(state.get("a")).toMatchObject({ status: "pending", voucherNumber: 13 });

    expect(await runInvoicing(deps(store, arca.soap))).toEqual({ authorized: 1, rejected: 0, retried: 0 });
    expect(state.get("a")).toMatchObject({ status: "authorized", voucherNumber: 13, cae: "75000000000013" });
    expect(arca.issued.size).toBe(1);
  });

  it("un número reservado que nunca llegó a ARCA se vuelve a usar si sigue siendo el siguiente", async () => {
    const arca = fakeArca({ lastNumber: 12 });
    const { store, state } = memoryStore([invoice("a", 1500, 13)]);
    await runInvoicing(deps(store, arca.soap));
    expect(state.get("a")).toMatchObject({ status: "authorized", voucherNumber: 13 });
  });

  it("si otro comprobante tomó el número reservado, pide uno nuevo", async () => {
    const arca = fakeArca({ lastNumber: 15 });
    const { store, state } = memoryStore([invoice("a", 1500, 13)]);
    await runInvoicing(deps(store, arca.soap));
    expect(state.get("a")).toMatchObject({ status: "authorized", voucherNumber: 16 });
  });

  it("el rechazo de ARCA queda con su motivo y libera el número", async () => {
    const arca = fakeArca({ reject: "El punto de venta no está habilitado" });
    const { store, state } = memoryStore([invoice("a", 1500)]);
    expect((await runInvoicing(deps(store, arca.soap))).rejected).toBe(1);
    expect(state.get("a")).toMatchObject({ status: "rejected", voucherNumber: null, error: "10015: El punto de venta no está habilitado" });
  });

  it("sin certificado no rechaza: reintenta y avisa qué falta", async () => {
    const arca = fakeArca();
    const { store, state } = memoryStore([invoice("a", 1500)]);
    await runInvoicing({ ...deps(store, arca.soap), credentials: () => null });
    expect(state.get("a")).toMatchObject({ status: "pending", attempts: 1, error: expect.stringMatching(/Falta el certificado de ARCA de homologación/) });
  });

  it("con otra corrida en curso no hace nada", async () => {
    const arca = fakeArca();
    const { store, lock } = memoryStore([invoice("a", 1500)]);
    lock("otra");
    expect(await runInvoicing(deps(store, arca.soap))).toEqual({ skipped: "otra corrida en curso", authorized: 0, rejected: 0, retried: 0 });
    expect(arca.calls).toEqual([]);
  });
});
