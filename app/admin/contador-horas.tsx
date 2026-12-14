import { eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { colaboradores, prestacoes } from "@/db/schema";
import { apurarDuracoesRelatorio, formatarDuracao, type DuracaoAtividade } from "@/lib/duracao-relatorios";
import { listaJson } from "@/lib/importacao-relatorios";
import { ativoNaCompetencia } from "@/lib/vinculo-colaborador";

type Colaborador = Pick<typeof colaboradores.$inferSelect,
  "authUserId" | "nomeCompleto" | "dataAdmissao" | "dataSaida"
>;

const MINUTOS_PREVISTOS_POR_MES = 160 * 60;

export default async function ContadorHoras({ usuarios, meses }: {
  usuarios: Colaborador[];
  meses: string[];
}) {
  const relatorios = meses.length ? await getDb().select({
    usuario: prestacoes.authUserId,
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
  for (const relatorio of relatorios) {
    const atividades = listaJson<DuracaoAtividade>(relatorio.atividades).filter(Boolean);
    const { minutos } = apurarDuracoesRelatorio(atividades, relatorio.totalMinutos, undefined, relatorio.status === "importado");
    minutosPorUsuario.set(relatorio.usuario, (minutosPorUsuario.get(relatorio.usuario) ?? 0) + minutos);
  }

  const totais = usuarios.map(usuario => {
    const mesesPrevistos = meses.filter(mes => ativoNaCompetencia(usuario, mes)).length;
    const trabalhados = Math.round(minutosPorUsuario.get(usuario.authUserId) ?? 0);
    const previstos = mesesPrevistos * MINUTOS_PREVISTOS_POR_MES;
    return { ...usuario, mesesPrevistos, trabalhados, previstos, diferenca: trabalhados - previstos };
  }).filter(item => item.mesesPrevistos > 0 || item.trabalhados > 0)
    .sort((a, b) => a.nomeCompleto.localeCompare(b.nomeCompleto, "pt-BR"));

  return (
    <section aria-label="Totais de horas por colaborador" className="mt-6 rounded-2xl border bg-white p-4 shadow-sm sm:p-5">
      <p className="text-sm text-slate-600">
        O contador usa os meses encerrados do filtro. A previsão é de 160 h por mês de vínculo, e a diferença é calculada subtraindo as horas previstas das trabalhadas.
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
              </tr>
            </thead>
            <tbody>
              {totais.map(({ authUserId, nomeCompleto, mesesPrevistos, trabalhados, previstos, diferenca }) => (
                <tr key={authUserId} className="border-b last:border-0">
                  <th scope="row" className="font-semibold">{nomeCompleto}</th>
                  <td className="text-right tabular-nums">{formatarDuracao(trabalhados)}</td>
                  <td className="text-right tabular-nums">
                    {formatarDuracao(previstos)}
                    <span className="block whitespace-nowrap text-xs text-slate-600">
                      {mesesPrevistos} {mesesPrevistos === 1 ? "mês" : "meses"}
                    </span>
                  </td>
                  <td className={`text-right font-bold tabular-nums ${diferenca < 0 ? "text-red-700" : diferenca > 0 ? "text-emerald-800" : ""}`}>
                    {diferenca < 0 ? "−" : diferenca > 0 ? "+" : ""}{formatarDuracao(Math.abs(diferenca))}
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
