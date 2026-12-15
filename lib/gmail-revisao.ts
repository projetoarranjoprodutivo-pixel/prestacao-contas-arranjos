import { b64url } from "@/lib/gmail-pendencias";
import type { PendenciaRevisao } from "@/lib/gmail-revisao-candidatos";

const encoder = new TextEncoder();
export const escopoLeituraGmail = "https://www.googleapis.com/auth/gmail.readonly";
export type ConsultaGmail = {
  usuario: string; expira: number; competencia: string; associacao: string;
  pendencias: PendenciaRevisao[];
};
async function chave(segredo: string) {
  return crypto.subtle.importKey("raw", encoder.encode(segredo), {name: "HMAC", hash: "SHA-256"}, false, ["sign", "verify"]);
}
const corpoAssinado = (corpo: string) => encoder.encode("gmail-revisao-v1:" + corpo);
export async function prepararConsultaGmail(dados: Omit<ConsultaGmail, "expira">, segredo: string) {
  const corpo = b64url(encoder.encode(JSON.stringify({...dados, expira: Date.now() + 20 * 60_000})));
  const assinatura = await crypto.subtle.sign("HMAC", await chave(segredo), corpoAssinado(corpo));
  return corpo + "." + b64url(new Uint8Array(assinatura));
}
export async function validarConsultaGmail(comprovante: string, usuario: string, segredo: string) {
  const [corpo, assinatura] = comprovante.split(".");
  if (!/^[\w-]{20,40000}\.[\w-]{43}$/.test(comprovante)) return null;
  try {
    const ok = await crypto.subtle.verify("HMAC", await chave(segredo),
      Uint8Array.from(Buffer.from(assinatura, "base64url")), corpoAssinado(corpo));
    if (!ok) return null;
    const dados = JSON.parse(Buffer.from(corpo, "base64url").toString("utf8")) as ConsultaGmail;
    if (dados.usuario !== usuario || dados.expira <= Date.now() ||
        !/^20\d{2}-(0[1-9]|1[0-2])$/.test(dados.competencia) ||
        !dados.associacao || !Array.isArray(dados.pendencias) || new Set(dados.pendencias.map(p => p.email)).size > 8) return null;
    return dados;
  } catch {
    return null;
  }
}
