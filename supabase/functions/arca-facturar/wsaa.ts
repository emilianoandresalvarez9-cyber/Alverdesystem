// WSAA: el servicio de autenticación de ARCA. Con el certificado se firma un pedido (TRA) y ARCA
// devuelve un ticket (token y sign) que dura unas 12 horas y sirve para WSFEv1.
import { escapeXml, tag, text, unescapeXml } from "./xml.ts";

export type Ticket = { token: string; sign: string; expiresAt: Date };

/** ISO con el desfasaje de Argentina (−03:00), como lo piden los ejemplos de ARCA. */
export function argentinaIso(date: Date): string {
  const local = new Date(date.getTime() - 3 * 3600_000);
  return local.toISOString().replace(/\.\d{3}Z$/, "-03:00");
}

/** El pedido de ticket. Vale 10 minutos hacia atrás y adelante, por si el reloj está corrido. */
export function buildTra(service: string, now: Date): string {
  const from = new Date(now.getTime() - 10 * 60_000);
  const to = new Date(now.getTime() + 10 * 60_000);
  return `<?xml version="1.0" encoding="UTF-8"?>` +
    `<loginTicketRequest version="1.0"><header>` +
    `<uniqueId>${Math.floor(now.getTime() / 1000)}</uniqueId>` +
    `<generationTime>${argentinaIso(from)}</generationTime>` +
    `<expirationTime>${argentinaIso(to)}</expirationTime>` +
    `</header><service>${escapeXml(service)}</service></loginTicketRequest>`;
}

export function loginCmsEnvelope(cmsBase64: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>` +
    `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:wsaa="http://wsaa.view.sua.dvadac.desein.afip.gov">` +
    `<soapenv:Header/><soapenv:Body><wsaa:loginCms><wsaa:in0>${cmsBase64}</wsaa:in0></wsaa:loginCms></soapenv:Body></soapenv:Envelope>`;
}

export class ArcaFault extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = "ArcaFault";
  }
}

/** Lee la respuesta de loginCms: el ticket, o el error de ARCA (soap:Fault). */
export function parseLoginResponse(xml: string): Ticket {
  const fault = tag(xml, "Fault");
  if (fault !== null) {
    throw new ArcaFault(text(fault, "faultcode") ?? "", text(fault, "faultstring") ?? "Error de WSAA sin detalle.");
  }
  const inner = tag(xml, "loginCmsReturn");
  if (inner === null) throw new ArcaFault("", "WSAA respondió sin ticket.");
  const ticket = unescapeXml(inner);
  const token = text(ticket, "token");
  const sign = text(ticket, "sign");
  const expiration = text(ticket, "expirationTime");
  if (!token || !sign || !expiration) throw new ArcaFault("", "El ticket de WSAA viene incompleto.");
  return { token, sign, expiresAt: new Date(expiration) };
}

/** Un ticket se reusa mientras le queden más de 10 minutos. */
export function ticketIsFresh(ticket: Ticket | null, now: Date): ticket is Ticket {
  return ticket !== null && ticket.expiresAt.getTime() - now.getTime() > 10 * 60_000;
}
