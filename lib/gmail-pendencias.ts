import { env } from "cloudflare:workers";

export const gmailConfig = env as typeof env & { GMAIL_CLIENT_ID?: string; GMAIL_CLIENT_SECRET?: string };
export const gmailPortal = "https://prestacao-contas-arranjos.arranjosprodutivoses.workers.dev";
export const remetentePrincipal = "arranjosprodutivos2026@gmail.com";
const encoder = new TextEncoder();
export const b64url = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");

export type MensagemPendencia = { nome: string; destinatario: string; assunto: string; html: string };
type Comprovante = { usuario: string; expira: number; mensagens: MensagemPendencia[] };

async function chaveAssinatura(segredo: string) {
  return crypto.subtle.importKey("raw", encoder.encode(segredo), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

export async function prepararEnvio(usuario: string, mensagens: MensagemPendencia[], segredo: string) {
  const dados: Comprovante = { usuario, expira: Date.now() + 30 * 60_000, mensagens };
  const corpo = b64url(encoder.encode(JSON.stringify(dados)));
  const assinatura = await crypto.subtle.sign("HMAC", await chaveAssinatura(segredo), encoder.encode("gmail-pendencias:" + corpo));
  return corpo + "." + b64url(new Uint8Array(assinatura));
}

export async function validarEnvio(comprovante: string, usuario: string, segredo: string) {
  const [corpo, assinatura, extra] = comprovante.split(".");
  if (!corpo || !assinatura || extra !== undefined) return null;
  const valido = await crypto.subtle.verify("HMAC", await chaveAssinatura(segredo),
    Uint8Array.from(Buffer.from(assinatura, "base64url")), encoder.encode("gmail-pendencias:" + corpo));
  if (!valido) return null;
  const dados = JSON.parse(Buffer.from(corpo, "base64url").toString("utf8")) as Comprovante;
  return dados.usuario === usuario && dados.expira > Date.now() ? dados : null;
}

export async function listarRemetentes(db: D1Database, usuario: string) {
  const tabela = await db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'gmail_contas_remetentes'").first();
  if (!tabela) return [];
  const {results} = await db.prepare("SELECT email FROM gmail_contas_remetentes WHERE usuario = ? ORDER BY email")
    .bind(usuario).all<{email: string}>();
  return results.map(item => item.email);
}

export async function recuperarToken(token: string, segredo: string, usuario: string, conta: string) {
  const [iv, cifrado] = token.split(".");
  const hash = await crypto.subtle.digest("SHA-256", encoder.encode("gmail-refresh-token-v1:" + segredo));
  const chave = await crypto.subtle.importKey("raw", hash, "AES-GCM", false, ["decrypt"]);
  const bytes = await crypto.subtle.decrypt({
    name: "AES-GCM", iv: Uint8Array.from(Buffer.from(iv, "base64url")),
    additionalData: encoder.encode(JSON.stringify([usuario, conta])),
  }, chave, Uint8Array.from(Buffer.from(cifrado, "base64url")));
  return new TextDecoder().decode(bytes);
}

export function montarMime(remetente: string, mensagem: MensagemPendencia) {
  const assunto = Buffer.from(mensagem.assunto).toString("base64");
  const html = Buffer.from(mensagem.html).toString("base64").match(/.{1,76}/g)?.join("\r\n") ?? "";
  return b64url(encoder.encode([
    "From: " + remetente, "To: " + mensagem.destinatario, "Subject: =?UTF-8?B?" + assunto + "?=",
    "MIME-Version: 1.0", "Content-Type: text/html; charset=UTF-8", "Content-Transfer-Encoding: base64", "", html,
  ].join("\r\n")));
}
