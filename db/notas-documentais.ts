import { inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { colaboradores, documentosAssociacao } from "@/db/schema";

export function carregarDadosNotasDocumentais(associacoes: ReadonlySet<string>) {
  const db = getDb();
  const sigla = sql<string>`replace(upper(trim(${documentosAssociacao.associacao})), ' ', '')`;
  const chaveAssociacao = sql<string>`case when ${sigla} = 'APROVIPA' then 'APPROVIPA' else ${sigla} end`;

  return Promise.all([
    db.select({
      associacao: documentosAssociacao.associacao,
      competencia: documentosAssociacao.competencia,
      notasFiscaisJson: documentosAssociacao.notasFiscaisJson,
    }).from(documentosAssociacao).where(inArray(chaveAssociacao, [...associacoes])),
    db.select({
      id: colaboradores.id,
      nomeCompleto: colaboradores.nomeCompleto,
      nomeEmpresarial: colaboradores.nomeEmpresarial,
      mei: colaboradores.mei,
      email: colaboradores.email,
      cargo: colaboradores.cargo,
      associacao: colaboradores.associacao,
      associacoesJson: colaboradores.associacoesJson,
      dataAdmissao: colaboradores.dataAdmissao,
      dataSaida: colaboradores.dataSaida,
    }).from(colaboradores),
  ]);
}
