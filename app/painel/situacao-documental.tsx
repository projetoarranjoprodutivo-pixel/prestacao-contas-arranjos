import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { carregarDadosNotasDocumentais } from "@/db/notas-documentais";
import { colaboradores, prestacoes } from "@/db/schema";
import { chaveArquivoNotaServico } from "@/lib/notas-servico";
import { arquivosNotasDocumentais, associacoesDocumentais, chaveAssociacaoDocumental, montarSituacaoDocumental } from "@/lib/situacao-documental-colaborador";

type Mes = { competencia: string; recebido: boolean; atual: boolean };
type Documento = { href: string; nome: string };

function Meses({ meses, descricao, arquivos }: {
  meses: Mes[];
  descricao: string;
  arquivos: (mes: Mes) => Documento[];
}) {
  const classeLink = "underline underline-offset-2 hover:bg-emerald-200 focus-visible:outline-2 focus-visible:outline-offset-2";
  return <div className="mt-3 flex flex-wrap items-start gap-2">{meses.map(mes => {
    const { competencia, recebido, atual } = mes;
    const classe = `rounded-full px-3 py-1.5 text-xs font-bold ${recebido ? "bg-emerald-100 text-emerald-900" : atual ? "bg-slate-100 text-slate-700" : "bg-rose-100 text-rose-900"}`;
    const texto = `${competencia} · ${recebido ? "EM DIA" : atual ? "EM ABERTO" : "PENDENTE"}`;
    const documentos = recebido ? arquivos(mes) : [];
    if (!documentos.length) {
      return <span key={competencia} className={classe} title={recebido ? "Sem arquivo identificado para esta competência" : undefined}>{texto}</span>;
    }
    if (documentos.length === 1) {
      return <a key={competencia} className={`${classe} ${classeLink}`} href={documentos[0].href} target="_blank" rel="noopener noreferrer"
        aria-label={`Abrir ${descricao}, ${competencia}, em nova aba`}>{texto}</a>;
    }
    return <details key={competencia} className="max-w-full">
      <summary className={`${classe} ${classeLink} cursor-pointer`}>{texto} ({documentos.length} arquivos)</summary>
      <ul className="mt-1 space-y-1 rounded-lg border border-emerald-200 bg-white p-2">
        {documentos.map(documento => <li key={documento.href}>
          <a href={documento.href} target="_blank" rel="noopener noreferrer" className="break-all text-xs font-bold text-emerald-800 underline">{documento.nome}</a>
        </li>)}
      </ul>
    </details>;
  })}</div>;
}

export default async function SituacaoDocumental({ cadastro, ano, colaboradorId }: {
  cadastro: typeof colaboradores.$inferSelect;
  ano?: string;
  colaboradorId?: number;
}) {
  const competenciaAno = String(montarSituacaoDocumental(cadastro, [], [], [], ano).ano);
  const associacoesVinculadas = new Set(associacoesDocumentais(cadastro).map(chaveAssociacaoDocumental));
  const competencias = Array.from({ length: 12 }, (_, i) => `${competenciaAno}-${String(i + 1).padStart(2, "0")}`);
  const [registros, [documentos, usuarios]] = await Promise.all([
    getDb().select({ id: prestacoes.id, competencia: prestacoes.competencia, status: prestacoes.status })
      .from(prestacoes).where(and(eq(prestacoes.authUserId, cadastro.authUserId), inArray(prestacoes.competencia, competencias))),
    carregarDadosNotasDocumentais(associacoesVinculadas),
  ]);
  const situacao = montarSituacaoDocumental(cadastro, usuarios, registros, documentos, competenciaAno);
  const notasPorMes = arquivosNotasDocumentais(
    usuarios, documentos, situacao.prestacoes.map(mes => mes.competencia), associacoesVinculadas, cadastro.id,
  );
  const prestacoesPorMes = new Map(registros.map(registro => [registro.competencia, registro.id]));

  function arquivosPrestacao({ competencia }: Mes): Documento[] {
    const id = prestacoesPorMes.get(competencia);
    if (id === undefined) return [];
    const seletor = colaboradorId ? `id=${id}` : `competencia=${encodeURIComponent(competencia)}`;
    return [{ href: `/api/prestacao/pdf?${seletor}&visualizar=1`, nome: "Prestação de contas" }];
  }

  function arquivosNota(associacao: string, { competencia }: Mes): Documento[] {
    const chave = chaveArquivoNotaServico(associacao, cadastro.id, competencia);
    return (notasPorMes.get(chave) ?? []).map(nota => ({
      nome: nota.nome,
      href: colaboradorId
        ? `/api/admin/documentos-associacao/arquivo?${new URLSearchParams({ key: nota.key })}`
        : `/api/painel/nota-fiscal?${new URLSearchParams({ associacao, competencia, key: nota.key })}`,
    }));
  }

 const faltamPrestacoes=situacao.prestacoes.filter(m=>!m.recebido&&!m.atual).length;
 const faltamNotas=situacao.notas.flatMap(n=>n.meses).filter(m=>!m.recebido&&!m.atual).length;
 return <section className="mt-7 rounded-2xl border border-slate-200 bg-white p-5" aria-label="Situação dos meus documentos">
 <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-bold">Situação dos meus documentos</h2><p className="mt-1 text-sm text-slate-600">Prestações de contas e notas fiscais de serviço por competência.</p></div><form className="flex items-center gap-2">{colaboradorId&&<input type="hidden" name="id" value={colaboradorId}/>}<label className="text-sm font-semibold">Ano<select name="ano" defaultValue={situacao.ano} className="ml-2 rounded-lg border border-slate-300 bg-white px-3 py-2">{situacao.anos.map(a=><option key={a} value={a}>{a}</option>)}</select></label><button className="rounded-lg bg-emerald-800 px-3 py-2 text-sm font-bold text-white">Consultar</button></form></div>
 {!situacao.prestacoes.length?<p className="mt-4 text-sm text-slate-600">Nenhuma competência de vínculo neste ano.</p>:<><div className="mt-5 grid gap-4 lg:grid-cols-2"><article className="rounded-xl border border-slate-200 p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">Minhas prestações de contas</h3><span className={`rounded-full px-3 py-1 text-xs font-bold ${faltamPrestacoes?"bg-rose-100 text-rose-900":"bg-emerald-100 text-emerald-900"}`}>{faltamPrestacoes?"COM PENDÊNCIAS":"EM DIA"}</span></div><p className="mt-2 text-sm text-slate-600">{faltamPrestacoes?`${faltamPrestacoes} competência(s) encerrada(s) sem prestação de contas.`:"Sem pendências nas competências encerradas."}</p><Meses meses={situacao.prestacoes} descricao="relatório da prestação de contas" arquivos={arquivosPrestacao}/></article><article className="rounded-xl border border-slate-200 p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">Minhas notas fiscais de serviço</h3><span className={`rounded-full px-3 py-1 text-xs font-bold ${faltamNotas?"bg-rose-100 text-rose-900":"bg-emerald-100 text-emerald-900"}`}>{faltamNotas?"COM PENDÊNCIAS":"EM DIA"}</span></div><p className="mt-2 text-sm text-slate-600">{faltamNotas?`${faltamNotas} competência(s) encerrada(s) sem nota fiscal identificada.`:"Sem pendências nas competências encerradas."}</p>{situacao.notas.map(n=><div className="mt-3" key={n.associacao}><p className="text-sm font-semibold">{n.associacao}</p><Meses meses={n.meses} descricao={`nota fiscal de serviço da ${n.associacao}`} arquivos={mes => arquivosNota(n.associacao, mes)}/></div>)}</article></div><p className="mt-4 text-xs text-slate-500">O mês atual fica em aberto até o envio. As pendências consideram os meses encerrados e o período do vínculo.</p></>}
 </section>;
}
