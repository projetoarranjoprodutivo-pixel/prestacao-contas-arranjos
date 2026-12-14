import { eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { colaboradores, prestacoes } from "@/db/schema";
import { apurarDuracoesRelatorio, formatarDuracao, type DuracaoAtividade } from "@/lib/duracao-relatorios";
import { listaJson } from "@/lib/importacao-relatorios";
import { associacoesDoColaborador, chaveAssociacaoNota } from "@/lib/notas-servico";
import { ativoNaCompetencia } from "@/lib/vinculo-colaborador";

type Colaborador = Pick<typeof colaboradores.$inferSelect,
  "authUserId" | "nomeCompleto" | "cargo" | "dataAdmissao" | "dataSaida" | "associacao" | "associacoesJson"
>;

const MINUTOS_PREVISTOS_POR_MES = 160 * 60;

export default async function ContadorHoras({ usuarios, meses }: {
  usuarios: Colaborador[];
  meses: string[];
}) {
  const relatorios = meses.length ? await getDb().select({
    usuario: prestacoes.authUserId,
    competencia: prestacoes.competencia,
    associacao: prestacoes.associacao,
    atividades: prestacoes.atividadesJson,
    totalMinutos: prestacoes.totalMinutos,
    status: prestacoes.status,
  }).from(prestacoes)
    .innerJoin(colaboradores, eq(prestacoes.authUserId, colaboradores.authUserId))
    .where(sql`
      ${prestacoes.competencia} in (select value from json_each(${JSON.stringify(meses)}))
      and ${prestacoes.status} <> 'rascunho'
    `) : [];

  const minutosPorUsuario = new Map<string, number>();
  const associacoesRecebidas = new Map<string, Set<string>>();
  const tecnicos = new Set(usuarios.filter(usuario => /^t[eé]cnic[oa]\b/i.test(usuario.cargo.trim()))
    .map(usuario => usuario.authUserId));
  for (const relatorio of relatorios) {
    if (tecnicos.has(relatorio.usuario)) {
      const atividades = listaJson<DuracaoAtividade>(relatorio.atividades).filter(Boolean);
      const { minutos } = apurarDuracoesRelatorio(atividades, relatorio.totalMinutos, undefined, relatorio.status === "importado");
      minutosPorUsuario.set(relatorio.usuario, (minutosPorUsuario.get(relatorio.usuario) ?? 0) + minutos);
    }
    const chave = `${relatorio.usuario}|${relatorio.competencia}`;
    const recebidas = associacoesRecebidas.get(chave) ?? new Set<string>();
    recebidas.add(chaveAssociacaoNota(relatorio.associacao));
    associacoesRecebidas.set(chave, recebidas);
  }

  const totais = usuarios.map(usuario => {
    const mesesDoVinculo = meses.filter(mes => ativoNaCompetencia(usuario, mes));
    const mesesPrevistos = mesesDoVinculo.length;
    const associacoes = associacoesDoColaborador(usuario);
    const faltantes = (associacoes.length ? associacoes : [""]).map(associacao => {
      const chaveAssociacao = chaveAssociacaoNota(associacao);
      const competencias = mesesDoVinculo.filter(mes => {
        const recebidas = associacoesRecebidas.get(`${usuario.authUserId}|${mes}`);
        return associacao ? !recebidas?.has(chaveAssociacao) : !recebidas?.size;
      });
      return { associacao, competencias };
    }).filter(item => item.competencias.length > 0);
    const totalFaltantes = faltantes.reduce((total, item) => total + item.competencias.length, 0);
    const usaHorasDoRelatorio = tecnicos.has(usuario.authUserId);
    const trabalhados = usaHorasDoRelatorio
      ? Math.round(minutosPorUsuario.get(usuario.authUserId) ?? 0)
      : mesesDoVinculo.filter(mes => associacoesRecebidas.has(`${usuario.authUserId}|${mes}`)).length * MINUTOS_PREVISTOS_POR_MES;
    const previstos = mesesPrevistos * MINUTOS_PREVISTOS_POR_MES;
    return { ...usuario, mesesPrevistos, trabalhados, previstos, diferenca: trabalhados - previstos, faltantes, totalFaltantes, usaHorasDoRelatorio };
  }).filter(item => item.mesesPrevistos > 0 || item.trabalhados > 0)
    .sort((a, b) => a.nomeCompleto.localeCompare(b.nomeCompleto, "pt-BR"));

  return (
    <section aria-label="Horas e prestações por colaborador" className="mt-6 rounded-2xl border bg-white p-4 shadow-sm sm:p-5">
      <p className="text-sm text-slate-600">
        A previsão é de 160 h por mês encerrado de vínculo. Para técnicos, o contador soma as horas dos relatórios. Para os demais cargos, aplica 160 h por mês com prestação recebida.
      </p>
      {totais.length ? (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm [&_td]:px-3 [&_td]:py-3 [&_th]:px-3 [&_th]:py-3">
            <thead className="bg-emerald-50 text-emerald-950">
              <tr>
                <th scope="col">Colaborador</th>
                <th scope="col" className="text-right">Horas trabalhadas</th>
                <th scope="col" className="text-right">Horas previstas</th>
                <th scope="col" className="text-right">Diferença</th>
                <th scope="col">Prestações faltantes</th>
              </tr>
            </thead>
            <tbody>
              {totais.map(({ authUserId, nomeCompleto, mesesPrevistos, trabalhados, previstos, diferenca, faltantes, totalFaltantes, usaHorasDoRelatorio }) => (
                <tr key={authUserId} className="border-b last:border-0">
                  <th scope="row" className="font-semibold">{nomeCompleto}</th>
                  <td className="text-right tabular-nums">
                    {formatarDuracao(trabalhados)}
                    {!usaHorasDoRelatorio && trabalhados > 0 && <span className="block text-xs text-slate-600">Padrão mensal</span>}
                  </td>
                  <td className="text-right tabular-nums">
                    {formatarDuracao(previstos)}
                    <span className="block whitespace-nowrap text-xs text-slate-600">
                      {mesesPrevistos} {mesesPrevistos === 1 ? "mês" : "meses"}
                    </span>
                  </td>
                  <td className={`text-right font-bold tabular-nums ${diferenca < 0 ? "text-red-700" : diferenca > 0 ? "text-emerald-800" : ""}`}>
                    {diferenca < 0 ? "−" : diferenca > 0 ? "+" : ""}{formatarDuracao(Math.abs(diferenca))}
                  </td>
                  <td className="min-w-36">
                    {totalFaltantes ? (
                      <details>
                        <summary className="cursor-pointer font-semibold text-red-700">
                          {totalFaltantes} {totalFaltantes === 1 ? "faltante" : "faltantes"}
                        </summary>
                        <ul className="mt-2 space-y-1 text-xs text-slate-600">
                          {faltantes.map(({ associacao, competencias }) => (
                            <li key={associacao}>
                              {associacao && <strong className="block">{associacao}</strong>}
                              {competencias.map(mes => `${mes.slice(5)}/${mes.slice(0, 4)}`).join(", ")}
                            </li>
                          ))}
                        </ul>
                      </details>
                    ) : (
                      <span className="text-slate-600">{mesesPrevistos ? "Nenhuma" : "—"}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="mt-4 rounded-lg bg-slate-50 p-4 text-sm text-slate-600">
          {meses.length ? "Nenhum colaborador com vínculo ou horas registradas no período." : "Selecione pelo menos um mês encerrado para consultar as horas."}
        </p>
      )}
    </section>
  );
}
