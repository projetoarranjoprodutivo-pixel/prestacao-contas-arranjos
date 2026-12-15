import { env } from "cloudflare:workers";
import { getAdminUser, isAdminEmail } from "@/lib/admin";
import { escopoLeituraGmail } from "@/lib/gmail-revisao";

export const runtime = "edge";
export const dynamic = "force-dynamic";

const portal = "https://prestacao-contas-arranjos.arranjosprodutivoses.workers.dev";
const rota = "/api/admin/gmail";
const retorno = portal + rota + "/callback";
const contaPrincipal = "arranjosprodutivos2026@gmail.com";
const escopo = "https://www.googleapis.com/auth/gmail.send";
const cookie = "__Secure-gmail-oauth";
const encoder = new TextEncoder();
const config = env as typeof env & { GMAIL_CLIENT_ID?: string; GMAIL_CLIENT_SECRET?: string };

function base64url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

async function protegerToken(token: string, segredo: string, usuario: string, conta: string) {
  const hash = await crypto.subtle.digest("SHA-256", encoder.encode("gmail-refresh-token-v1:" + segredo));
  const chave = await crypto.subtle.importKey("raw", hash, "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cifrado = await crypto.subtle.encrypt({
    name: "AES-GCM", iv, additionalData: encoder.encode(JSON.stringify([usuario, conta])),
  }, chave, encoder.encode(token));
  return base64url(iv) + "." + base64url(new Uint8Array(cifrado));
}

async function prepararBanco(db: D1Database) {
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS gmail_oauth_estados (
      estado TEXT PRIMARY KEY, usuario TEXT NOT NULL, verificador TEXT NOT NULL, expira INTEGER NOT NULL
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS gmail_contas_remetentes (
      usuario TEXT NOT NULL, email TEXT NOT NULL, token_cifrado TEXT NOT NULL,
      PRIMARY KEY (usuario, email)
    )`),
  ]);
}

function voltar(resultado: "conectado" | "cancelado" | "falha" | "leitura-conectada" | "leitura-removida" | "leitura-conta-incorreta" | "leitura-falha") {
  return new Response(null, {status: 303, headers: {
    Location: rota + "?resultado=" + resultado,
    "Cache-Control": "no-store",
    "Set-Cookie": cookie + "=; Max-Age=0; HttpOnly; Secure; SameSite=Lax; Path=" + rota,
  }});
}

function htmlSeguro(valor: string) {
  return valor.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

export async function POST(request: Request) {
  const admin = await getAdminUser();
  if (!admin || request.headers.get("origin") !== portal || new URL(request.url).pathname !== rota) {
    return new Response("Acesso restrito.", {status: 403});
  }
  const {DB: db, GMAIL_CLIENT_ID: clientId, GMAIL_CLIENT_SECRET: segredo} = config;
  if (!db || !clientId || !segredo) return voltar("falha");

  const finalidade = (await request.formData().catch(() => null))?.get("finalidade");
  const leitura = finalidade === "leitura";
  const desconectar = finalidade === "remover-leitura";
  if ((leitura || desconectar) && !isAdminEmail(admin.email)) {
    return new Response("Acesso restrito.", {status: 403});
  }
  if (desconectar) {
    const existe = await db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'gmail_revisao_leitura'").first();
    if (existe) await db.prepare("DELETE FROM gmail_revisao_leitura WHERE usuario = ?").bind(admin.userId).run();
    return voltar("leitura-removida");
  }
  const estado = (leitura ? "leitura_" : "") + base64url(crypto.getRandomValues(new Uint8Array(32)));
  const verificador = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const desafio = base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(verificador))));
  await prepararBanco(db);
  await db.batch([
    db.prepare("DELETE FROM gmail_oauth_estados WHERE expira < ?").bind(Date.now()),
    db.prepare("INSERT INTO gmail_oauth_estados VALUES (?, ?, ?, ?)").bind(estado, admin.userId, verificador, Date.now() + 600_000),
  ]);
  const parametros = new URLSearchParams({
    client_id: clientId, redirect_uri: retorno, response_type: "code",
    scope: "openid email " + (leitura ? escopoLeituraGmail : escopo), access_type: "offline", prompt: "select_account consent",
    state: estado, code_challenge: desafio, code_challenge_method: "S256",
  });
  return new Response(null, {status: 303, headers: {
    Location: "https://accounts.google.com/o/oauth2/v2/auth?" + parametros,
    "Cache-Control": "no-store",
    "Set-Cookie": cookie + "=" + estado + "; Max-Age=600; HttpOnly; Secure; SameSite=Lax; Path=" + rota,
  }});
}

export async function GET(request: Request) {
  const admin = await getAdminUser();
  if (!admin) return new Response(null, {status: 303, headers: {Location: "/entrar-administracao"}});
  const url = new URL(request.url);
  const {DB: db, GMAIL_CLIENT_ID: clientId, GMAIL_CLIENT_SECRET: segredo} = config;

  if (url.pathname === rota + "/callback") {
    const estado = url.searchParams.get("state");
    const cookieEstado = request.headers.get("cookie")?.split(/;\s*/).find(item => item.startsWith(cookie + "="))?.slice(cookie.length + 1);
    if (!db || !clientId || !segredo || !estado || estado !== cookieEstado) return voltar("falha");
    const leitura = estado.startsWith("leitura_");
    const falhaOAuth = leitura ? "leitura-falha" : "falha";
    try {
      if (leitura && !isAdminEmail(admin.email)) return voltar(falhaOAuth);
      const sessao = await db.prepare("DELETE FROM gmail_oauth_estados WHERE estado = ? AND usuario = ? AND expira >= ? RETURNING verificador")
        .bind(estado, admin.userId, Date.now()).first<{ verificador: string }>();
      if (!sessao) return voltar(falhaOAuth);
      if (url.searchParams.has("error")) return voltar("cancelado");
      const code = url.searchParams.get("code");
      if (!code) return voltar(falhaOAuth);
      const resposta = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        body: new URLSearchParams({
          grant_type: "authorization_code", code, redirect_uri: retorno,
          client_id: clientId, client_secret: segredo, code_verifier: sessao.verificador,
        }),
      });
      if (!resposta.ok) return voltar(falhaOAuth);
      const dados = await resposta.json<{access_token?: string; refresh_token?: string; scope?: string}>();
      if (!dados.access_token || !dados.refresh_token || !dados.scope?.split(/\s+/).includes(leitura ? escopoLeituraGmail : escopo)) return voltar(falhaOAuth);
      const identidade = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
        headers: {Authorization: "Bearer " + dados.access_token},
      });
      if (!identidade.ok) return voltar(falhaOAuth);
      const perfil = await identidade.json<{email?: string; email_verified?: boolean}>();
      const email = perfil.email?.trim().toLowerCase();
      if (!perfil.email_verified || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return voltar(falhaOAuth);
      if (leitura) {
        if (email !== contaPrincipal) return voltar("leitura-conta-incorreta");
        await db.prepare(`CREATE TABLE IF NOT EXISTS gmail_revisao_leitura (
          usuario TEXT PRIMARY KEY, token_cifrado TEXT NOT NULL
        )`).run();
        const token = await protegerToken(dados.refresh_token, segredo, admin.userId, email + ":leitura");
        await db.prepare(`INSERT INTO gmail_revisao_leitura VALUES (?, ?)
          ON CONFLICT(usuario) DO UPDATE SET token_cifrado = excluded.token_cifrado`).bind(admin.userId, token).run();
        return voltar("leitura-conectada");
      }
      const token = await protegerToken(dados.refresh_token, segredo, admin.userId, email);
      await db.prepare(`INSERT INTO gmail_contas_remetentes VALUES (?, ?, ?)
        ON CONFLICT(usuario, email) DO UPDATE SET token_cifrado = excluded.token_cifrado`)
        .bind(admin.userId, email, token).run();
      return voltar("conectado");
    } catch {
      return voltar(falhaOAuth);
    }
  }

  if (url.pathname !== rota) return new Response("Página indisponível.", {status: 404});
  const pendentes = [!db && "DB", !clientId && "GMAIL_CLIENT_ID", !segredo && "GMAIL_CLIENT_SECRET"].filter(Boolean);
  const disponivel = pendentes.length === 0;
  const contas = db && disponivel ? await (async () => {
    await prepararBanco(db);
    const registros = await db.prepare("SELECT email FROM gmail_contas_remetentes WHERE usuario = ? ORDER BY email")
      .bind(admin.userId).all<{email: string}>();
    return registros.results;
  })() : [];
  const podeLer = isAdminEmail(admin.email);
  const leituraAtiva = db && disponivel && podeLer
    && await db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'gmail_revisao_leitura'").first()
    && await db.prepare("SELECT 1 FROM gmail_revisao_leitura WHERE usuario = ?").bind(admin.userId).first();
  const resultado = url.searchParams.get("resultado");
  const mensagem = resultado === "conectado" ? "Conta autorizada pelo Google."
    : resultado === "leitura-conectada" ? "Consulta de anexos autorizada pelo Google."
    : resultado === "leitura-removida" ? "Conexão de leitura removida do painel. A conta remetente não foi alterada."
    : resultado === "leitura-conta-incorreta" ? "Autorize apenas a caixa principal do projeto para consultar anexos."
    : resultado === "leitura-falha" ? "O Google não concluiu a autorização de leitura. Confira a configuração e a permissão concedida."
    : resultado === "cancelado" ? "Autorização cancelada."
    : resultado === "falha" ? "O Google não concluiu a autorização. Confira o usuário de teste, a permissão de envio e as credenciais do Worker." : "";
  const lista = contas.map(item => "<li>" + htmlSeguro(item.email) + "</li>").join("");
  return new Response(`<!doctype html><html lang="pt-BR"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Contas remetentes | Arranjos Produtivos</title>
    <style>body{font:1rem system-ui;background:#f3f6f4;color:#172620;margin:0}main{max-width:40rem;margin:3rem auto;padding:2rem;background:white;border-radius:1rem}a{color:#075d48}button{font:inherit;font-weight:700;background:#075d48;color:white;border:0;border-radius:.5rem;padding:.65rem 1rem;cursor:pointer}</style>
    <main><a href="/admin?aba=pendencias">Voltar às pendências</a>
    <h1>Contas remetentes</h1><p>Conta principal: <strong>${contaPrincipal}</strong></p>
    ${lista ? "<h2>Contas autorizadas</h2><ul>" + lista + "</ul>" : "<p>Nenhuma conta autorizada.</p>"}
    ${mensagem ? '<p role="status">' + mensagem + "</p>" : ""}
    ${disponivel ? '<form method="post"><button>Incluir conta de e-mail</button></form>' : "<p>Configuração pendente no Worker: " + pendentes.join(", ") + ".</p>"}
    ${disponivel && podeLer ? '<section id="consulta-anexos"><h2>Consulta de anexos em Pendências</h2><p>O Google pedirá uma autorização adicional, somente de leitura, para a caixa principal do projeto. O piloto consulta nomes de anexos relacionados às pendências selecionadas e não baixa arquivos, envia e-mails nem dá baixa nos documentos.</p><form method="post"><button name="finalidade" value="leitura">' + (leituraAtiva ? "Reconectar consulta de anexos" : "Autorizar consulta de anexos") + '</button></form>' + (leituraAtiva ? '<form method="post"><button name="finalidade" value="remover-leitura">Remover conexão de leitura do painel</button></form>' : '') + '</section>' : ''}
    </main></html>`, {headers: {
    "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https://accounts.google.com; base-uri 'none'; frame-ancestors 'none'",
  }});
}
