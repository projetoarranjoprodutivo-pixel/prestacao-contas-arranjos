import type { associacoes, documentosAssociacao, prestacoes } from "@/db/schema";
import { categoriaDaNota } from "@/lib/classificacao-notas";
import { ehEntregaMudas, quantidadeEntregue } from "@/lib/entregas-mudas";
import { propriedadeIdentificada, type BaseFomento } from "@/lib/fomento-aderes";
import { formatarMoeda, numeroMonetario } from "@/lib/moeda";

type Associacao = typeof associacoes.$inferSelect;
type Documento = Pick<typeof documentosAssociacao.$inferSelect, "competencia" | "notasFiscaisJson" | "extratosJson">;
type Prestacao = Pick<typeof prestacoes.$inferSelect, "authUserId" | "atividadesJson" | "totalMinutos" | "competencia">;
type Nota = {
  key?: string; nome?: string; numeroNota?: string; dataEmissao?: string; cnpjPrestador?: string;
  quantidade?: string; valor?: string; descricao?: string; categoriaNota?: string; fornecedor?: string;
  prestador?: string; unidade?: string; valorUnitario?: string;
};
type Atividade = {
  tipoAtividade?: string; executada?: boolean; propriedade?: string; agricultor?: string; beneficiario?: string;
  resumo?: string; tipoMuda?: string; quantidadeMudas?: string;
};
export type VinculoBancario = { extrato: string; lancamento: string; nota: string; centavos: number };

export type DadosTermoFinal = {
  inicio: string; fim: string; tipo: "Colaboração" | "Fomento"; termo: string; processo: string;
  chamamento: string; oficio: string; objeto: string; vigencia: string; representante: string;
  conta: string; repasse: string; dataRepasse: string;
};

const vazio = "__________________";
const texto = (valor: unknown) => typeof valor === "string" ? valor.trim() : "";
const numero = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
const mes = (valor: string) => valor.replace(/^(\d{4})-(\d{2})$/, "$2/$1");
const data = (valor: string) => valor.replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$3/$2/$1");
const centavos = (valor: unknown) => Math.round(numeroMonetario(valor) * 100);
const valor = (quantia: number) => formatarMoeda(quantia / 100, "—");
const normalizar = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();

function lista<T>(json: string): T[] {
  try {
    const itens: unknown = JSON.parse(json);
    return Array.isArray(itens) ? itens.filter(item => item && typeof item === "object") as T[] : [];
  } catch {
    return [];
  }
}

export function dadosPrestacaoFinal(
  cadastro: Associacao, termo: DadosTermoFinal, relatorios: Prestacao[], documentos: Documento[],
  vinculos: VinculoBancario[], base: BaseFomento | null,
) {
  const { inicio, fim } = termo;
  const periodo = inicio === fim ? mes(inicio) : `${mes(inicio)} a ${mes(fim)}`;
  const entidade = texto(cadastro.razaoSocial) || cadastro.nome;
  const local = [cadastro.municipio, cadastro.uf].map(texto).filter(Boolean).join("/") || vazio;
  const endereco = [[cadastro.endereco, cadastro.numero].map(texto).filter(Boolean).join(", "),
    texto(cadastro.bairro), local === vazio ? "" : local, cadastro.cep ? `CEP ${cadastro.cep}` : ""].filter(Boolean).join(", ");
  const numeroTermo = termo.termo || base?.numero || vazio;
  const tipo = termo.tipo;
  const atividades = relatorios.flatMap(r => lista<Atividade>(r.atividadesJson)).filter(a => a.executada !== false);
  const tipos = atividades.map(a => normalizar(texto(a.tipoAtividade)));
  const visitas = tipos.filter(t => t === "VISITA TECNICA").length;
  const eventos = tipos.filter(t => /DIA DE CAMPO|SEMINARIO|TREINAMENTO|CAPACITACAO/.test(t)).length;
  const propriedades = new Set(atividades.map(propriedadeIdentificada).map(normalizar).filter(Boolean)).size;
  const pessoas = new Set(relatorios.map(r => r.authUserId)).size;
  const horas = relatorios.reduce((soma, r) => soma + r.totalMinutos, 0) / 60;
  const entregas = atividades.filter(ehEntregaMudas).reduce((soma, a) => soma + quantidadeEntregue(a), 0);
  const colheita = tipos.filter(t => /COLHEITA|COMERCIALIZACAO/.test(t)).length;
  const mesesExecucao = [...new Set(relatorios.map(r => r.competencia))].sort().map(mes).join(", ") || "—";

  const notas = new Map<string, Nota & { referencia: string }>();
  const extratos = new Map<string, string>();
  for (const documento of documentos) {
    for (const extrato of lista<{ key?: string; nome?: string }>(documento.extratosJson)) {
      if (extrato.key) extratos.set(extrato.key, texto(extrato.nome) || "Extrato");
    }
    for (const nota of lista<Nota>(documento.notasFiscaisJson)) {
      if (!nota.key || notas.has(nota.key)) continue;
      const referencia = /^\d{4}-\d{2}-\d{2}$/.test(texto(nota.dataEmissao))
        ? texto(nota.dataEmissao).slice(0, 7) : documento.competencia;
      notas.set(nota.key, { ...nota, referencia });
    }
  }
  const tipoNota = (nota: Nota) => categoriaDaNota(nota);
  const documentoNota = (nota: Nota) => texto(nota.numeroNota) ? `NF ${nota.numeroNota}` : texto(nota.nome) || "—";
  const aquisicoes = [...notas.values()].filter(nota => nota.referencia >= inicio && nota.referencia <= fim &&
    (tipoNota(nota) === "mudas" || (tipoNota(nota) === "outras" && texto(nota.descricao) && Number.isFinite(centavos(nota.valor)))));
  const valoresFiscais = aquisicoes.map(nota => centavos(nota.valor)).filter(Number.isFinite);
  const totalFiscal = valoresFiscais.reduce((soma, item) => soma + item, 0);
  const tabelaAquisicoes = aquisicoes.map((nota, i) => [
    String(i + 1).padStart(2, "0"), texto(nota.descricao) || "Mudas e insumos", texto(nota.unidade) || "—",
    texto(nota.quantidade) || "—", formatarMoeda(nota.valorUnitario, "—"), documentoNota(nota), formatarMoeda(nota.valor, "—"),
  ]);

  const tabelaFinanceira: string[][] = [];
  const repasse = centavos(termo.repasse);
  if (Number.isFinite(repasse)) {
    tabelaFinanceira.push(["Repasse", "Crédito informado", "—", "—", termo.dataRepasse ? mes(termo.dataRepasse.slice(0, 7)) : periodo, data(termo.dataRepasse) || "—", valor(repasse)]);
  }
  let totalSaidas = 0;
  const saidas = [];
  for (const vinculo of vinculos) {
    const nota = notas.get(vinculo.nota);
    if (!nota || !extratos.has(vinculo.extrato)) continue;
    try {
      const [dia, descricao] = JSON.parse(vinculo.lancamento.slice(0, vinculo.lancamento.lastIndexOf(":"))) as [string, string];
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || dia.slice(0, 7) < inicio || dia.slice(0, 7) > fim) continue;
      saidas.push({ dia, descricao, nota, centavos: vinculo.centavos });
    } catch { continue; }
  }
  saidas.sort((a, b) => a.dia.localeCompare(b.dia));
  for (const saida of saidas) {
    const categoria = { mudas: "Mudas e insumos", servico: "Serviço", outras: "Outras notas" }[tipoNota(saida.nota)];
    tabelaFinanceira.push([categoria, texto(saida.nota.prestador) || texto(saida.nota.fornecedor) || texto(saida.descricao),
      "—", documentoNota(saida.nota), mes(saida.nota.referencia), data(saida.dia), valor(saida.centavos)]);
    totalSaidas += saida.centavos;
  }

  const resultadoAtividades = atividades.length
    ? `Atividades registradas: ${numero.format(atividades.length)}. Visitas técnicas: ${numero.format(visitas)}. Registros de formação: ${numero.format(eventos)}. Horas nas prestações: ${numero.format(horas)}.`
    : "Sem atividades registradas nas prestações do período.";
  const resultadoMudas = `Registros fiscais de aquisição: ${numero.format(aquisicoes.length)}. Mudas com entrega registrada: ${numero.format(entregas)}.`;
  const resultadoColheita = colheita ? `${numero.format(colheita)} registros de atividades de colheita ou comercialização.` : "Sem registros específicos nas prestações do período.";
  const metas = base?.metas ?? [];
  const tabelaExecucao = [
    ["Cadastro, apoio técnico e trabalho de campo", "Execução física", "Visitas e formação", `${visitas} visitas e ${eventos} registros de formação`,
      metas.find(m => m.indicador === "selecao")?.periodicidade || "—", mesesExecucao],
    ["Mudas e insumos", "Aquisição e distribuição", "Itens do Anexo 1", `${numero.format(entregas)} mudas com entrega registrada`,
      metas.find(m => m.indicador === "mudas")?.periodicidade || "—", aquisicoes.length ? [...new Set(aquisicoes.map(n => n.referencia))].sort().map(mes).join(", ") : "—"],
    ["Colheita e vendas", "Contínua", "Registros de produção e vendas", String(colheita), "—", colheita ? mesesExecucao : "—"],
  ];
  return {
    campos: {
      ASSOCIACAO: cadastro.nome, ENTIDADE: entidade, ENTIDADE_MAIUSCULA: entidade.toLocaleUpperCase("pt-BR"),
      CNPJ: texto(cadastro.cnpj) || vazio, ENDERECO: endereco || vazio, LOCAL: local,
      TIPO_TERMO: tipo, TIPO_TERMO_MAIUSCULO: `TERMO DE ${tipo.toLocaleUpperCase("pt-BR")}`,
      TERMO: numeroTermo, PROCESSO: termo.processo || vazio, CHAMAMENTO: termo.chamamento || vazio,
      OFICIO: termo.oficio || "_____/_____", REPRESENTANTE: termo.representante || texto(cadastro.presidenteNome) || vazio,
      OBJETO: termo.objeto || base?.objetivoGeral || vazio, VIGENCIA: termo.vigencia || (base ? `${mes(base.inicio)} a ${mes(base.termino)}` : vazio),
      PERIODO: periodo, CONTA: termo.conta || vazio,
      NOTA_AQUISICOES: aquisicoes.length ? `Total dos valores fiscais disponíveis em ${valoresFiscais.length} de ${aquisicoes.length} registros de aquisição.` : "Sem registros fiscais de aquisição identificados no período selecionado.",
      TOTAL_FISCAL: valoresFiscais.length ? valor(totalFiscal) : "—",
      ATIVIDADES: resultadoAtividades, MUDAS: resultadoMudas, COLHEITA: resultadoColheita,
      CONCLUSAO: `Registros de execução do período de ${periodo}. ${resultadoAtividades} ${resultadoMudas}`,
      PESSOAS: `Responsáveis com prestações registradas no período: ${pessoas}.`,
      CONTRIBUICAO: resultadoAtividades, BENEFICIARIOS: `Propriedades ou beneficiários distintos identificados nas atividades registradas: ${propriedades}.`,
      PONTOS_POSITIVOS: eventos ? `${eventos} registros de formação e atividades de campo.` : vazio,
      ATENDIMENTO: visitas ? `Visitas técnicas registradas nas prestações do período: ${visitas}.` : vazio,
      NOTA_FINANCEIRA: saidas.length ? `Total de ${saidas.length} saídas vinculadas a notas fiscais. Confira os demais lançamentos e saldos diretamente nos extratos.` : "Sem pagamentos vinculados a notas fiscais na conferência de extratos do período.",
      TOTAL_SAIDAS: saidas.length ? valor(totalSaidas) : "—",
    },
    tabelas: {
      AQUISICAO: tabelaAquisicoes.length ? tabelaAquisicoes : [["—", "Sem registros no período"]],
      EXECUCAO: tabelaExecucao,
      FINANCEIRO: tabelaFinanceira.length ? tabelaFinanceira : [["—", "Sem registros no período"]],
    },
  };
}
