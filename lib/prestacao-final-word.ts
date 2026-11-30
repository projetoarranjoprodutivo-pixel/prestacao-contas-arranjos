import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

export const modelosPrestacaoFinal = [
  ["oficio", "Oficio_Encaminhamento_Prestacao_de_Contas"],
  ["relatorio-final", "Relatorio_Final_Cumprimento_do_Objeto"],
  ["anexo-1", "Anexo_1_Relacao_de_Itens_Adquiridos"],
  ["anexo-2", "Anexo_2_Relatorio_Execucao_Integral_do_Objeto"],
  ["anexo-3", "Anexo_3_Relatorio_Execucao_Fisico_Financeira"],
] as const;

function escapar(valor: string) {
  return valor.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

export function preencherModeloWord(
  modelo: Uint8Array,
  campos: Record<string, string>,
  tabelas: Record<string, string[][]>,
) {
  const arquivo = unzipSync(modelo);
  const caminho = "word/document.xml";
  if (!arquivo[caminho]) throw new Error("Modelo Word inválido.");
  const xml = strFromU8(arquivo[caminho]).replace(/\{\{([A-Z_]+)\}\}/g, (_, chave) => {
    if (!Object.hasOwn(campos, chave)) throw new Error("Campo do modelo Word sem configuração.");
    return escapar(campos[chave]).replaceAll("{", "&#123;");
  });
  const linhas = xml.replace(/<w:tr(?:\s[^>]*)?>[\s\S]*?<\/w:tr>/g, linha => {
    const tabela = linha.match(/\{\{(AQUISICAO|EXECUCAO|FINANCEIRO)_0\}\}/)?.[1];
    if (!tabela) return linha;
    const dados = tabelas[tabela];
    return dados.map(celulas => linha.replace(
      /\{\{(?:AQUISICAO|EXECUCAO|FINANCEIRO)_(\d+)\}\}/g,
      (_, coluna) => escapar(celulas[Number(coluna)] ?? "—"),
    )).join("");
  });
  arquivo[caminho] = strToU8(linhas);
  return zipSync(arquivo, { level: 1 });
}
