export const categoriasChecklist = {
  termo: "Termo e plano de trabalho",
  relatorio: "Relatórios técnicos",
  nota: "Notas fiscais",
  extrato: "Extratos",
  imagem: "Fotos anexadas",
  fisica: "Outros comprovantes de execução física",
} as const;

type Categoria = keyof typeof categoriasChecklist;
type Situacao = "localizado" | "indisponivel" | "nao_verificado";

export type ArquivoChecklist = {
  key: string;
  caminho: string;
  categoria: Categoria;
  inicio?: string;
  fim?: string;
  fotos?: string;
};

export type ResultadoChecklist = {
  associacao: string;
  meses: { competencia: string; totais: Record<Exclude<Categoria, "termo">, number>; relatoriosComExtracao: number }[];
  arquivos: (Omit<ArquivoChecklist, "key" | "fotos"> & { situacao: Situacao })[];
};

function mesesDoPeriodo(inicio: string, fim: string) {
  const meses: string[] = [];
  let ano = Number(inicio.slice(0, 4));
  let mes = Number(inicio.slice(5));
  while (true) {
    const competencia = `${ano}-${String(mes).padStart(2, "0")}`;
    if (competencia > fim) return meses;
    meses.push(competencia);
    if (++mes === 13) { mes = 1; ano++; }
  }
}

/** Only probes bounded storage existence. This does not open files or validate their content. */
export async function montarChecklistPrestacao(
  filtro: { associacao: string; inicio: string; fim: string },
  arquivos: ArquivoChecklist[],
  localizar: (key: string) => Promise<boolean>,
  limite = 20,
): Promise<ResultadoChecklist> {
  const chaves = [...new Set(arquivos.map(arquivo => arquivo.key))];
  const situacoes = new Map<string, Situacao>();
  for (let i = 0; i < Math.min(chaves.length, limite); i += 4) {
    await Promise.all(chaves.slice(i, Math.min(i + 4, limite)).map(async key => {
      try { situacoes.set(key, await localizar(key) ? "localizado" : "indisponivel"); }
      catch { situacoes.set(key, "nao_verificado"); }
    }));
  }
  return {
    associacao: filtro.associacao,
    meses: mesesDoPeriodo(filtro.inicio, filtro.fim).map(competencia => {
      const totais = { relatorio: 0, nota: 0, extrato: 0, imagem: 0, fisica: 0 };
      const contados = new Set<string>();
      let relatoriosComExtracao = 0;
      for (const arquivo of arquivos) {
        const { categoria, inicio, fim, key, fotos } = arquivo;
        if (categoria === "termo" || !inicio || !fim || inicio > competencia || fim < competencia) continue;
        const id = `${categoria}:${key}`;
        if (contados.has(id)) continue;
        contados.add(id);
        totais[categoria]++;
        if (categoria === "relatorio" && fotos) relatoriosComExtracao++;
      }
      return { competencia, totais, relatoriosComExtracao };
    }),
    arquivos: arquivos.map(({ key, caminho, categoria, inicio, fim }) => ({
      caminho, categoria, inicio, fim, situacao: situacoes.get(key) || "nao_verificado",
    })),
  };
}
