import { z } from "zod";
import { getAdminUser } from "@/lib/admin";
import { gmailConfig, gmailPortal, montarMime, recuperarToken, validarEnvio } from "@/lib/gmail-pendencias";

export const runtime = "edge";

const pedidoSchema = z.object({
  comprovante: z.string().min(1).max(2_000_000),
  remetente: z.string().email().max(254),
  indice: z.number().int().nonnegative(),
});

export async function POST(request: Request) {
  if (request.headers.get("origin") !== gmailPortal) return Response.json({estado: "restrito"}, {status: 403});
  const admin = await getAdminUser();
  if (!admin) return Response.json({estado: "restrito"}, {status: 403});

  const { DB: db, GMAIL_CLIENT_ID: clientId, GMAIL_CLIENT_SECRET: segredo } = gmailConfig;
  if (!db || !clientId || !segredo) return Response.json({estado: "indisponivel"}, {status: 503});
  const pedido = pedidoSchema.safeParse(await request.json().catch(() => null));
  if (!pedido.success) return Response.json({estado: "invalido"}, {status: 400});
  const { comprovante, remetente, indice } = pedido.data;
  const lote = await validarEnvio(comprovante, admin.userId, segredo);
  const mensagem = lote?.mensagens[indice];
  if (!mensagem) return Response.json({estado: "expirado"}, {status: 409});

  const conta = await db.prepare("SELECT token_cifrado FROM gmail_contas_remetentes WHERE usuario = ? AND email = ?")
    .bind(admin.userId, remetente).first<{token_cifrado: string}>();
  if (!conta) return Response.json({estado: "reconectar"}, {status: 409});

  const refresh = await recuperarToken(conta.token_cifrado, segredo, admin.userId, remetente).catch(() => null);
  if (!refresh) return Response.json({estado: "reconectar"});

  let acesso: string | undefined;
  try {
    const resposta = await fetch("https://oauth2.googleapis.com/token", {method: "POST", body: new URLSearchParams({
      client_id: clientId, client_secret: segredo, grant_type: "refresh_token", refresh_token: refresh,
    })});
    if (!resposta.ok) {
      const dados = await resposta.json<{error?: string}>().catch(() => null);
      if (dados?.error === "invalid_grant") return Response.json({estado: "reconectar"});
      const motivo = dados?.error === "invalid_client"
        ? "O Google recusou as credenciais OAuth do portal. Confira o ID e o segredo do cliente configurados em Produção."
        : `O Google recusou a renovação da autorização (HTTP ${resposta.status}).`;
      return Response.json({estado: "falha", motivo, interromper: true});
    }
    acesso = (await resposta.json<{access_token?: string}>()).access_token;
  } catch {
    return Response.json({estado: "falha", motivo: "Não foi possível consultar a autorização no Google.", interromper: true});
  }
  if (!acesso) return Response.json({estado: "reconectar"});

  await db.prepare(`CREATE TABLE IF NOT EXISTS gmail_envios_pendencias (
    id TEXT PRIMARY KEY, estado TEXT NOT NULL, criado_em INTEGER NOT NULL
  )`).run();
  // Uma tentativa por mensagem deste lote. Se a resposta se perder, uma nova
  // tentativa consulta o registro existente antes de chamar o Gmail.
  const id = comprovante.split(".")[1] + ":" + indice;
  const reserva = await db.prepare("INSERT OR IGNORE INTO gmail_envios_pendencias VALUES (?, 'incerto', ?)")
    .bind(id, Date.now()).run();
  if (!reserva.meta.changes) {
    const existente = await db.prepare("SELECT estado FROM gmail_envios_pendencias WHERE id = ?").bind(id).first<{estado: string}>();
    return Response.json({estado: existente?.estado ?? "incerto"});
  }
  let estado = "incerto";
  let motivo: string | undefined;
  let interromper = false;
  try {
    const resposta = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
      method: "POST",
      headers: {Authorization: "Bearer " + acesso, "Content-Type": "application/json"},
      body: JSON.stringify({raw: montarMime(remetente, mensagem)}),
    });
    if (resposta.ok) estado = "enviado";
    else if (resposta.status >= 400 && resposta.status < 500 && resposta.status !== 408) {
      estado = "falha";
      const dados = await resposta.json<{error?: {
        errors?: {reason?: string}[];
        details?: {reason?: string}[];
      }}>().catch(() => null);
      const codigos = new Set([
        ...(dados?.error?.errors ?? []).map(item => item.reason),
        ...(dados?.error?.details ?? []).map(item => item.reason),
      ]);
      interromper = [401, 403, 429].includes(resposta.status);
      if (codigos.has("SERVICE_DISABLED") || codigos.has("accessNotConfigured")) {
        motivo = "A API Gmail está desativada ou indisponível no projeto do cliente OAuth. Confira o projeto Email no Google Cloud.";
      } else if (resposta.status === 401 || codigos.has("ACCESS_TOKEN_SCOPE_INSUFFICIENT") || codigos.has("insufficientPermissions")) {
        estado = "reconectar";
      } else {
        motivo = `O Gmail recusou o envio (HTTP ${resposta.status}).`;
      }
    }
  } catch {
    // O Gmail pode ter recebido a mensagem antes de a conexão cair.
  }
  if (estado === "falha" || estado === "reconectar") await db.prepare("DELETE FROM gmail_envios_pendencias WHERE id = ?").bind(id).run();
  else await db.prepare("UPDATE gmail_envios_pendencias SET estado = ? WHERE id = ?").bind(estado, id).run();
  return Response.json({estado, motivo, interromper});
}
