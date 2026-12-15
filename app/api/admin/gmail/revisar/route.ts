import { getAdminUser, isAdminEmail } from "@/lib/admin";
import { gmailConfig, gmailPortal, recuperarToken, remetentePrincipal } from "@/lib/gmail-pendencias";
import { escopoLeituraGmail, validarConsultaGmail } from "@/lib/gmail-revisao";
import { arquivosDaMensagem, emailDeConsulta, sugerirAnexos,
  type AnexoGmail, type CandidatoGmail } from "@/lib/gmail-revisao-candidatos";

export const runtime = "edge";
export const dynamic = "force-dynamic";
const base = "https://gmail.googleapis.com/gmail/v1/users/me/messages";
const limite = 35;
const responder = (body: object, status = 200) =>
  Response.json(body, {status, headers: {"Cache-Control": "no-store"}});

function camposMIME(niveis: number): string {
  return "filename,mimeType,body(size)" + (niveis ? ",parts(" + camposMIME(niveis - 1) + ")" : "");
}
type MensagemApi = {
  id?: string;
  labelIds?: string[];
  internalDate?: string;
  payload?: AnexoGmail & {headers?: Array<{name: string; value: string}>};
};

export async function POST(request: Request) {
  if (request.headers.get("origin") !== gmailPortal) return responder({estado: "restrito"}, 403);
  const admin = await getAdminUser();
  if (!admin || !isAdminEmail(admin.email)) return responder({estado: "restrito"}, 403);
  const { DB: db, GMAIL_CLIENT_ID: clientId, GMAIL_CLIENT_SECRET: segredo } = gmailConfig;
  if (!db || !clientId || !segredo) return responder({estado: "indisponivel"}, 503);
  const pedido = await request.json().catch(() => null);
  if (typeof pedido?.consulta !== "string" || pedido.consulta.length > 40_050)
    return responder({estado: "invalido"}, 400);
  const paginaToken = pedido.paginaToken;
  if (paginaToken !== undefined && (typeof paginaToken !== "string" || !/^[A-Za-z0-9_+=/.-]{1,512}$/.test(paginaToken)))
    return responder({estado: "invalido"}, 400);
  const consulta = await validarConsultaGmail(pedido.consulta, admin.userId, segredo);
  if (!consulta) return responder({estado: "expirado"}, 409);
  const emails = [...new Set(consulta.pendencias.map(p => p.email).filter(e => emailDeConsulta.test(e)))];
  if (!emails.length) return responder({estado: "consultado", candidatos: [], parcial: false});
  try {
    const tabela = await db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'gmail_revisao_leitura'").first();
    if (!tabela) return responder({estado: "autorizar"}, 409);
    const conta = await db.prepare("SELECT token_cifrado FROM gmail_revisao_leitura WHERE usuario = ?")
      .bind(admin.userId).first<{token_cifrado: string}>();
    if (!conta) return responder({estado: "autorizar"}, 409);
    const refresh = await recuperarToken(conta.token_cifrado, segredo, admin.userId, remetentePrincipal + ":leitura").catch(() => null);
    if (!refresh) return responder({estado: "autorizar"}, 409);
    const renovacao = await fetch("https://oauth2.googleapis.com/token", {method: "POST", body: new URLSearchParams({
      client_id: clientId, client_secret: segredo, grant_type: "refresh_token", refresh_token: refresh,
    }), signal: AbortSignal.timeout(8000)});
    if (!renovacao.ok) {
      const erro = await renovacao.json<{error?: string}>().catch(() => null);
      if (erro?.error === "invalid_grant") return responder({estado: "autorizar"}, 409);
      return responder({estado: "falha"}, 502);
    }
    const token = await renovacao.json<{ access_token?: string; scope?: string }>();
    if (!token.access_token || (token.scope && !token.scope.split(/\s+/).includes(escopoLeituraGmail)))
      return responder({estado: "autorizar"}, 409);
    const headers = {Authorization: "Bearer " + token.access_token};
    const [ano, mes] = consulta.competencia.split("-").map(Number);
    // Gmail interpreta datas simples em Pacific Time; segundos Unix mantêm os limites alinhados ao Brasil.
    const depois = Date.UTC(ano, mes - 1, 1, 3) / 1000;
    const antes = Date.UTC(ano, mes + 3, 1, 3) / 1000;
    const q = "has:attachment -in:sent -in:drafts after:" + depois + " before:" + antes +
      " {" + emails.map(email => "from:" + email).join(" ") + "}";
    const qs = new URLSearchParams({q, maxResults: String(limite), fields: "messages(id),nextPageToken"});
    if (paginaToken) qs.set("pageToken", paginaToken);
    const lista = await fetch(base + "?" + qs, {headers, signal: AbortSignal.timeout(8000)});
    if (!lista.ok) {
      if (lista.status === 401 || lista.status === 403) return responder({estado: "autorizar"}, 409);
      return responder({estado: "falha"}, 502);
    }
    const pagina = await lista.json<{messages?: {id?: string}[]; nextPageToken?: string}>();
    const ids = [...new Set((pagina.messages ?? []).map(m => m.id ?? "").filter(id => /^[A-Za-z0-9_-]{5,64}$/.test(id)))];
    const detalhes = new URLSearchParams({format: "full",
      fields: "id,labelIds,internalDate,payload(headers," + camposMIME(4) + ")"});
    const candidatos: CandidatoGmail[] = [];
    let parcial = false;
    for (let i = 0; i < ids.length; i += 7) {
      const resultados = await Promise.allSettled(ids.slice(i, i + 7).map(async id => {
        const resposta = await fetch(base + "/" + id + "?" + detalhes, {headers, signal: AbortSignal.timeout(8000)});
        if (!resposta.ok) throw Error("gmail-mensagem");
        const mensagem = await resposta.json<MensagemApi>();
        const ms = Number(mensagem.internalDate);
        if (!Number.isFinite(ms) || ms < depois * 1000 || ms >= antes * 1000 || mensagem.id !== id) return [];
        const from = mensagem.payload?.headers?.find(h => h.name.toLowerCase() === "from")?.value ?? "";
        return sugerirAnexos({id, labels: mensagem.labelIds, from,
          recebidoEm: new Date(ms).toISOString(), arquivos: arquivosDaMensagem(mensagem.payload)},
          consulta.pendencias, consulta.competencia);
      }));
      for (const resultado of resultados) {
        if (resultado.status === "fulfilled") candidatos.push(...resultado.value);
        else parcial = true;
      }
    }
    return responder({estado: "consultado", candidatos, parcial,
      proximaPagina: pagina.nextPageToken});
  } catch {
    return responder({estado: "falha"}, 502);
  }
}
