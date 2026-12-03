import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { getDb } from "@/db";
import { carregarDadosNotasDocumentais } from "@/db/notas-documentais";
import { colaboradores } from "@/db/schema";
import { chaveArquivoNotaServico } from "@/lib/notas-servico";
import { arquivosNotasDocumentais, associacoesDocumentais, chaveAssociacaoDocumental } from "@/lib/situacao-documental-colaborador";

export const runtime = "edge";

export async function GET(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return new Response("Acesso não autorizado.", { status: 401 });

  const params = new URL(request.url).searchParams;
  const key = params.get("key") ?? "";
  const competencia = params.get("competencia") ?? "";
  const associacao = chaveAssociacaoDocumental(params.get("associacao") ?? "");
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(competencia) || !associacao
      || !(key.startsWith("associacoes-financeiro/") || key.startsWith("prestacoes/"))) {
    return new Response("Documento inválido.", { status: 400 });
  }

  const cadastro = await getDb().query.colaboradores.findFirst({
    columns: { id: true, associacao: true, associacoesJson: true },
    where: eq(colaboradores.authUserId, user.userId),
  });
  if (!cadastro || !associacoesDocumentais(cadastro).some(nome => chaveAssociacaoDocumental(nome) === associacao)) {
    return new Response("Nota fiscal não encontrada.", { status: 404 });
  }

  const associacoes = new Set([associacao]);
  const [documentos, usuarios] = await carregarDadosNotasDocumentais(associacoes);
  const arquivos = arquivosNotasDocumentais(usuarios, documentos, [competencia], associacoes, cadastro.id);
  const nota = arquivos.get(chaveArquivoNotaServico(associacao, cadastro.id, competencia))?.find(arquivo => arquivo.key === key);
  if (!nota) return new Response("Nota fiscal não encontrada.", { status: 404 });

  if (!env.BUCKET) return new Response("Armazenamento de documentos indisponível.", { status: 503 });
  const arquivo = await env.BUCKET.get(nota.key, "stream");
  if (!arquivo) return new Response("O arquivo da nota fiscal não está disponível.", { status: 404 });

  const extensao = nota.key.split(".").at(-1)?.toLowerCase();
  const tipos: Record<string, string> = {
    pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg",
    png: "image/png", webp: "image/webp",
  };
  const tipo = extensao && Object.hasOwn(tipos, extensao) ? tipos[extensao] : "application/octet-stream";
  const nome = `nota-fiscal-${competencia}.${tipo === "application/octet-stream" ? "bin" : extensao}`;
  return new Response(arquivo, {
    headers: {
      "Content-Type": tipo,
      "Content-Disposition": `inline; filename="${nome}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
