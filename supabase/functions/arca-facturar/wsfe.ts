// WSFEv1: el servicio de factura electrónica de ARCA (comprobantes A, B y C, mercado interno).
import { escapeXml, tag, tags, text } from "./xml.ts";

export type Auth = { token: string; sign: string; cuit: string };
export type ArcaMessage = { code: string; message: string };

const NS = "http://ar.gov.afip.dif.FEV1/";

export function soapAction(method: string): string {
  return `${NS}${method}`;
}

function envelope(method: string, body: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>` +
    `<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ar="${NS}">` +
    `<soap:Body><ar:${method}>${body}</ar:${method}></soap:Body></soap:Envelope>`;
}

function authXml(auth: Auth): string {
  return `<ar:Auth><ar:Token>${escapeXml(auth.token)}</ar:Token><ar:Sign>${escapeXml(auth.sign)}</ar:Sign><ar:Cuit>${auth.cuit}</ar:Cuit></ar:Auth>`;
}

function messages(xml: string, group: string, item: string): ArcaMessage[] {
  const block = tag(xml, group);
  if (block === null) return [];
  return tags(block, item).map((entry) => ({ code: text(entry, "Code") ?? "", message: text(entry, "Msg") ?? "" }));
}

export function describeMessages(list: readonly ArcaMessage[]): string {
  return list.map((m) => (m.code ? `${m.code}: ${m.message}` : m.message)).join(" · ");
}

/** Importe con dos decimales y punto, como lo pide ARCA. */
export function amount(value: number): string {
  return (Math.round(value * 100) / 100).toFixed(2);
}

/** «2026-11-29» en Argentina → «20261129». */
export function arcaDate(date: Date): string {
  const local = new Date(date.getTime() - 3 * 3600_000);
  return local.toISOString().slice(0, 10).replace(/-/g, "");
}

/** «20261209» → «2026-12-09». */
export function isoFromArcaDate(value: string): string {
  return `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;
}

// ---------- FECompUltimoAutorizado ----------

export function lastAuthorizedRequest(auth: Auth, pointOfSale: number, voucherType: number): string {
  return envelope("FECompUltimoAutorizado", `${authXml(auth)}<ar:PtoVta>${pointOfSale}</ar:PtoVta><ar:CbteTipo>${voucherType}</ar:CbteTipo>`);
}

export function parseLastAuthorized(xml: string): { number: number } | { errors: ArcaMessage[] } {
  const errors = messages(xml, "Errors", "Err");
  if (errors.length > 0) return { errors };
  const number = text(xml, "CbteNro");
  if (number === null) return { errors: [{ code: "", message: "ARCA no informó el último número." }] };
  return { number: Number(number) };
}

// ---------- FECAESolicitar ----------

export type VoucherRequest = {
  pointOfSale: number;
  voucherType: number;
  number: number;
  date: Date;
  total: number;
};

/**
 * Factura C a consumidor final (DocTipo 99, sin identificar). Monotributo: el neto es el total y
 * no hay IVA. CondicionIVAReceptorId 5 = consumidor final (RG 5616).
 */
export function requestCaeRequest(auth: Auth, voucher: VoucherRequest): string {
  if (voucher.voucherType !== 11) {
    throw new Error("Por ahora sólo se emite Factura C (monotributo). La Factura B necesita la alícuota de IVA de cada producto.");
  }
  const total = amount(voucher.total);
  const detail =
    `<ar:FECAEDetRequest>` +
    `<ar:Concepto>1</ar:Concepto><ar:DocTipo>99</ar:DocTipo><ar:DocNro>0</ar:DocNro>` +
    `<ar:CbteDesde>${voucher.number}</ar:CbteDesde><ar:CbteHasta>${voucher.number}</ar:CbteHasta>` +
    `<ar:CbteFch>${arcaDate(voucher.date)}</ar:CbteFch>` +
    `<ar:ImpTotal>${total}</ar:ImpTotal><ar:ImpTotConc>0.00</ar:ImpTotConc><ar:ImpNeto>${total}</ar:ImpNeto>` +
    `<ar:ImpOpEx>0.00</ar:ImpOpEx><ar:ImpTrib>0.00</ar:ImpTrib><ar:ImpIVA>0.00</ar:ImpIVA>` +
    `<ar:MonId>PES</ar:MonId><ar:MonCotiz>1</ar:MonCotiz><ar:CondicionIVAReceptorId>5</ar:CondicionIVAReceptorId>` +
    `</ar:FECAEDetRequest>`;
  return envelope("FECAESolicitar",
    `${authXml(auth)}<ar:FeCAEReq><ar:FeCabReq><ar:CantReg>1</ar:CantReg><ar:PtoVta>${voucher.pointOfSale}</ar:PtoVta>` +
    `<ar:CbteTipo>${voucher.voucherType}</ar:CbteTipo></ar:FeCabReq><ar:FeDetReq>${detail}</ar:FeDetReq></ar:FeCAEReq>`);
}

export type CaeResult =
  | { kind: "authorized"; cae: string; caeDueDate: string; observations: ArcaMessage[] }
  | { kind: "rejected"; reasons: ArcaMessage[] };

export function parseRequestCae(xml: string): CaeResult {
  const errors = messages(xml, "Errors", "Err");
  const detail = tag(xml, "FECAEDetResponse") ?? "";
  const observations = messages(detail, "Observaciones", "Obs");
  const result = text(detail, "Resultado") ?? text(xml, "Resultado");
  const cae = text(detail, "CAE");
  const due = text(detail, "CAEFchVto");
  if (result === "A" && cae && due) return { kind: "authorized", cae, caeDueDate: isoFromArcaDate(due), observations };
  const reasons = [...errors, ...observations];
  return { kind: "rejected", reasons: reasons.length > 0 ? reasons : [{ code: "", message: "ARCA rechazó el comprobante sin detalle." }] };
}

// ---------- FECompConsultar ----------

export function queryVoucherRequest(auth: Auth, pointOfSale: number, voucherType: number, number: number): string {
  return envelope("FECompConsultar",
    `${authXml(auth)}<ar:FeCompConsReq><ar:CbteTipo>${voucherType}</ar:CbteTipo><ar:CbteNro>${number}</ar:CbteNro><ar:PtoVta>${pointOfSale}</ar:PtoVta></ar:FeCompConsReq>`);
}

export type QueryResult =
  | { kind: "found"; cae: string; caeDueDate: string; total: number }
  | { kind: "missing" }
  | { kind: "error"; errors: ArcaMessage[] };

/** ARCA responde el error 602 cuando el comprobante no existe. */
export function parseQueryVoucher(xml: string): QueryResult {
  const errors = messages(xml, "Errors", "Err");
  if (errors.some((e) => e.code === "602")) return { kind: "missing" };
  if (errors.length > 0) return { kind: "error", errors };
  const result = tag(xml, "ResultGet");
  const cae = result ? text(result, "CodAutorizacion") : null;
  const due = result ? text(result, "FchVto") : null;
  const total = result ? text(result, "ImpTotal") : null;
  if (!cae || !due) return { kind: "missing" };
  return { kind: "found", cae, caeDueDate: isoFromArcaDate(due), total: Number(total ?? "0") };
}
