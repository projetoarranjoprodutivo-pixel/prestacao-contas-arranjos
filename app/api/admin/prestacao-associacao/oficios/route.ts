import { Buffer } from "node:buffer";
import { env } from "cloudflare:workers";
import { and, between, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { associacoes, documentosAssociacao, prestacoes } from "@/db/schema";
import { getAderesOrAdminUser } from "@/lib/admin";
import { baseFomento } from "@/lib/fomento-aderes";
import { numeroMonetario } from "@/lib/moeda";
import { dadosPrestacaoFinal, type VinculoBancario } from "@/lib/prestacao-final-dados";
import { anexosDoPacote, termoCadastrado } from "@/lib/prestacao-final-pacote";
import { montarChecklistPrestacao, type ArquivoChecklist } from "@/lib/prestacao-final-preflight";
import { modelosPrestacaoFinal, preencherModeloWord } from "@/lib/prestacao-final-word";

export const runtime = "edge";

const mes = z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/);
const texto = (max: number) => z.string().trim().max(max).default("");
const campos = z.object({
  associacao: z.string().min(1).max(200),
  conferir: z.boolean().default(false),
  inicio: mes, fim: mes,
  tipo: z.enum(["", "Colaboração", "Fomento"]),
  termo: texto(40), processo: texto(60), chamamento: texto(60), oficio: texto(40),
  objeto: texto(600), vigencia: texto(120), representante: texto(160), conta: texto(150),
  repasse: texto(35).refine(v => !v || (Number.isFinite(numeroMonetario(v)) && numeroMonetario(v) >= 0)),
  dataRepasse: z.string().trim().refine(v => !v || /^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v)).default(""),
}).refine(v => v.inicio <= v.fim);

async function vinculosDaAssociacao(banco: D1Database, nome: string) {
  const tabela = await banco.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'vinculos_extrato_nota'").first();
  if (!tabela) return [];
  return (await banco.prepare(
    "SELECT extrato, lancamento, nota, centavos FROM vinculos_extrato_nota WHERE associacao = ?",
  ).bind(nome).all<VinculoBancario>()).results;
}

export async function POST(request: Request) {
  if (!await getAderesOrAdminUser()) return Response.json({ message: "Acesso restrito." }, { status: 403 });
  const entrada = campos.safeParse(await request.json().catch(() => null));
  if (!entrada.success) {
    return Response.json({ message: "Confira a associação, o período e os dados do termo." }, { status: 400 });
  }

  try {
    const { DB: banco, ASSETS: arquivos, BUCKET: comprovantes } = env;
    if (!banco || !comprovantes) throw new Error("Banco ou comprovantes indisponíveis.");
    const termo = entrada.data;
    const db = getDb();
    const cadastro = await db.query.associacoes.findFirst({
      where: and(eq(associacoes.nome, termo.associacao), eq(associacoes.ativo, true)),
    });
    if (!cadastro) return Response.json({ message: "Associação não encontrada." }, { status: 404 });
    const [relatorios, documentos] = await Promise.all([
      db.select({
        authUserId: prestacoes.authUserId, competencia: prestacoes.competencia,
        atividadesJson: prestacoes.atividadesJson, totalMinutos: prestacoes.totalMinutos,
        anexosJson: prestacoes.anexosJson,
      }).from(prestacoes).where(and(eq(prestacoes.associacao, cadastro.nome), between(prestacoes.competencia, termo.inicio, termo.fim))),
      db.select({
        competencia: documentosAssociacao.competencia, extratosJson: documentosAssociacao.extratosJson,
        notasFiscaisJson: documentosAssociacao.notasFiscaisJson,
      }).from(documentosAssociacao).where(eq(documentosAssociacao.associacao, cadastro.nome)).orderBy(documentosAssociacao.competencia),
    ]);
    const base = baseFomento(cadastro.cnpj, cadastro.documentosJson);
    const baseDoTermo = base && termo.tipo !== "Colaboração" && termo.inicio >= base.inicio && termo.fim <= base.termino &&
      (!termo.termo || termo.termo.replace(/^0+/, "") === base.numero.replace(/^0+/, "")) ? base : null;
    const filtro = {
      ...termo, tipo: termo.tipo || (baseDoTermo ? "Fomento" : "Colaboração"), hashTermo: baseDoTermo?.sha256,
    };
    const inventario: ArquivoChecklist[] | undefined = termo.conferir ? [] : undefined;
    const anexos = anexosDoPacote(cadastro.documentosJson, documentos, relatorios, filtro, inventario);
    if (inventario) {
      const resultado = await montarChecklistPrestacao(filtro, inventario, async key => {
        const arquivo = await comprovantes.get(key, "stream");
        if (!arquivo) return false;
        await arquivo.cancel().catch(() => {});
        return true;
      });
      return Response.json(resultado, { headers: { "Cache-Control": "private, no-store" } });
    }
    if (!arquivos) throw new Error("Modelos indisponíveis.");
    const [vinculos, modelos] = await Promise.all([
      vinculosDaAssociacao(banco, cadastro.nome),
      Promise.all(modelosPrestacaoFinal.map(async ([modelo, nome]) => {
        const resposta = await arquivos.fetch(new URL(`/templates/prestacao-final/${modelo}.docx`, request.url));
        if (!resposta.ok) throw new Error(`Modelo indisponível: ${modelo}`);
        return { nome, bytes: new Uint8Array(await resposta.arrayBuffer()) };
      })),
    ]);
    const { campos: valores, tabelas } = dadosPrestacaoFinal(cadastro, filtro, relatorios, documentos, vinculos, baseDoTermo);
    const sigla = cadastro.nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9_-]+/g, "-");
    const documentosWord = modelos.map(({ nome, bytes }) => ({
      caminho: `${nome}_${sigla}.docx`, bytes: preencherModeloWord(bytes, valores, tabelas),
    }));
    const lista = [...documentosWord, ...anexos].map(item => {
      if ("bytes" in item) {
        return { caminho: item.caminho, base64: Buffer.from(item.bytes).toString("base64") };
      }
      const params = new URLSearchParams({ key: item.key });
      if (item.key.startsWith("associacoes/")) {
        params.set("associacao", String(cadastro.id));
        return { caminho: item.caminho, url: `/api/admin/prestacao-associacao/oficios?${params}` };
      }
      return { caminho: item.caminho, fotos: item.fotos, url: `/api/admin/documentos-associacao/arquivo?${params}` };
    });
    return Response.json({
      nome: `Prestacao_Final_${sigla}_${termo.inicio}_${termo.fim}.zip`,
      arquivos: lista,
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (erro) {
    console.error("Falha ao gerar prestação final em Word:", erro);
    return Response.json({ message: "Não foi possível gerar o ofício e os anexos." }, { status: 500 });
  }
}


export async function GET(request: Request) {
  if (!await getAderesOrAdminUser()) return new Response("Acesso restrito.", { status: 403 });
  const { searchParams } = new URL(request.url);
  const id = Number(searchParams.get("associacao"));
  const key = searchParams.get("key") || "";
  if (!Number.isSafeInteger(id) || id < 1 || !key.startsWith(`associacoes/${id}/`)) {
    return new Response("Termo inválido.", { status: 400 });
  }
  const cadastro = await getDb().query.associacoes.findFirst({
    columns: { documentosJson: true },
    where: and(eq(associacoes.id, id), eq(associacoes.ativo, true)),
  });
  if (!cadastro || !termoCadastrado(cadastro.documentosJson, key)) {
    return new Response("Termo não encontrado.", { status: 404 });
  }
  if (!env.BUCKET) return new Response("Armazenamento indisponível.", { status: 503 });
  const arquivo = await env.BUCKET.get(key, "stream");
  if (!arquivo) return new Response("Termo não encontrado.", { status: 404 });
  return new Response(arquivo, {
    headers: { "Content-Type": "application/pdf", "Cache-Control": "private, no-store" },
  });
}
