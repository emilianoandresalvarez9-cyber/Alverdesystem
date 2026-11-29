// Firma del pedido de ticket (TRA) en CMS/PKCS#7 con el certificado de ARCA. Recibe node-forge
// como parámetro: en Deno se importa de npm:, en las pruebas de Vitest del paquete instalado.
import type forgeType from "node-forge";

type Forge = typeof forgeType;

export function signTra(forge: Forge, tra: string, certificatePem: string, privateKeyPem: string, now = new Date()): string {
  const certificate = forge.pki.certificateFromPem(certificatePem);
  const key = forge.pki.privateKeyFromPem(privateKeyPem);
  const signed = forge.pkcs7.createSignedData();
  signed.content = forge.util.createBuffer(tra, "utf8");
  signed.addCertificate(certificate);
  signed.addSigner({
    key,
    certificate,
    digestAlgorithm: forge.pki.oids.sha256!,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType!, value: forge.pki.oids.data! },
      { type: forge.pki.oids.messageDigest! },
      // node-forge tipa el valor como string, pero acepta y necesita un Date.
      { type: forge.pki.oids.signingTime!, value: now as unknown as string }
    ]
  });
  signed.sign();
  return forge.util.encode64(forge.asn1.toDer(signed.toAsn1()).getBytes());
}
