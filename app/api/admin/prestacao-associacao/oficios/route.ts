import { env } from "cloudflare:workers";
import { and, between, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { associacoes, documentosAssociacao, prestacoes } from "@/db/schema";
import { getAderesOrAdminUser } from "@/lib/admin";
import { baseFomento } from "@/lib/fomento-aderes";
import { numeroMonetario } from "@/lib/moeda";
import { dadosPrestacaoFinal, type VinculoBancario } from "@/lib/prestacao-final-dados";
import { anexosDoPacote, gerarZipPrestacao } from "@/lib/prestacao-final-pacote";
import { modelosPrestacaoFinal, preencherModeloWord } from "@/lib/prestacao-final-word";

export const runtime = "edge";

const mes = z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/);
const texto = (max: number) => z.string().trim().max(max).default("");
const campos = z.object({
  associacao: z.string().min(1).max(200),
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
    if (!banco || !arquivos || !comprovantes) throw new Error("Banco, modelos ou comprovantes indisponíveis.");
    const termo = entrada.data;
    const db = getDb();
    const cadastro = await db.query.associacoes.findFirst({
      where: and(eq(associacoes.nome, termo.associacao), eq(associacoes.ativo, true)),
    });
    if (!cadastro) return Response.json({ message: "Associação não encontrada." }, { status: 404 });
    const [relatorios, documentos, vinculos, modelos] = await Promise.all([
      db.select({
        authUserId: prestacoes.authUserId, competencia: prestacoes.competencia,
        atividadesJson: prestacoes.atividadesJson, totalMinutos: prestacoes.totalMinutos,
        anexosJson: prestacoes.anexosJson,
      }).from(prestacoes).where(and(eq(prestacoes.associacao, cadastro.nome), between(prestacoes.competencia, termo.inicio, termo.fim))),
      db.select({
        competencia: documentosAssociacao.competencia, extratosJson: documentosAssociacao.extratosJson,
        notasFiscaisJson: documentosAssociacao.notasFiscaisJson,
      }).from(documentosAssociacao).where(eq(documentosAssociacao.associacao, cadastro.nome)).orderBy(documentosAssociacao.competencia),
      vinculosDaAssociacao(banco, cadastro.nome),
      Promise.all(modelosPrestacaoFinal.map(async ([modelo, nome]) => {
        const resposta = await arquivos.fetch(new URL(`/templates/prestacao-final/${modelo}.docx`, request.url));
        if (!resposta.ok) throw new Error(`Modelo indisponível: ${modelo}`);
        return { nome, bytes: new Uint8Array(await resposta.arrayBuffer()) };
      })),
    ]);
    const base = baseFomento(cadastro.cnpj, cadastro.documentosJson);
    const baseDoTermo = base && termo.tipo !== "Colaboração" && termo.inicio >= base.inicio && termo.fim <= base.termino &&
      (!termo.termo || termo.termo.replace(/^0+/, "") === base.numero.replace(/^0+/, "")) ? base : null;
    const { campos: valores, tabelas } = dadosPrestacaoFinal(cadastro, { ...termo, tipo: termo.tipo || (baseDoTermo ? "Fomento" : "Colaboração") }, relatorios, documentos, vinculos, baseDoTermo);
    const sigla = cadastro.nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9_-]+/g, "-");
    const documentosWord = modelos.map(({ nome, bytes }) => ({
      caminho: `${nome}_${sigla}.docx`, bytes: preencherModeloWord(bytes, valores, tabelas),
    }));
    const anexos = anexosDoPacote(cadastro.documentosJson, documentos, relatorios, {
      ...termo, tipo: termo.tipo || (baseDoTermo ? "Fomento" : "Colaboração"), hashTermo: baseDoTermo?.sha256,
    });
    const pacote = gerarZipPrestacao([...documentosWord, ...anexos], key => comprovantes.get(key, "arrayBuffer"));
    return new Response(pacote, {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="Prestacao_Final_${sigla}_${termo.inicio}_${termo.fim}.zip"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (erro) {
    console.error("Falha ao gerar prestação final em Word:", erro);
    return Response.json({ message: "Não foi possível gerar o ofício e os anexos." }, { status: 500 });
  }
}
