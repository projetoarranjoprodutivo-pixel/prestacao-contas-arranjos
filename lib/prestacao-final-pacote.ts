import type { ArquivoChecklist } from "@/lib/prestacao-final-preflight";
import type { EntradaZip } from "@/lib/zip-prestacao";
import { categoriaDaNota } from "@/lib/classificacao-notas";
import { competenciaDaNota, type VinculoNotaServico } from "@/lib/notas-servico";
import { listaJson } from "@/lib/importacao-relatorios";

const [fisica, financeira, notas, tecnicos] = [
  "01 - Execução_Fisica", "02 - Execução_Financeira", "03_ Notas_Fiscais", "04_Relatorios_ tecnicos",
];
type Arquivo = {
  key: string; nome?: string; tipo?: string; categoria?: string; sha256?: string;
  competenciaInicio?: string; competenciaFim?: string; competencia?: string;
  dataEmissao?: string; categoriaNota?: string; descricao?: string; origemLeitura?: string;
  vinculoPrestacao?: VinculoNotaServico; importacaoHash?: string;
};
type Filtro = { inicio: string; fim: string; tipo: string; termo: string; hashTermo?: string };
const normalizar = (texto: string) => texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
const mesValido = (texto: string | undefined) => texto && /^20\d{2}-(0[1-9]|1[0-2])$/.test(texto) ? texto : "";
const nomeSeguro = (nome: string) => nome.normalize("NFC").replace(/[<>:"/\\|?*\u0000-\u001F]/g, "_")
  .trim().replace(/^\.+|[ .]+$/g, "")
  .replace(/^(CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?=\.|$)/i, "_$1");

function arquivos(json: string, prefixo: string) {
  return listaJson<Arquivo>(json).filter(arquivo => typeof arquivo?.key === "string" && arquivo.key.startsWith(prefixo));
}

function identificarTermo(documentos: Arquivo[], filtro: Filtro) {
  const { tipo, termo, hashTermo, inicio } = filtro;
  const esperado = termo.match(/^(\d+)\s*[/.-]\s*(20\d{2})$/);
  let candidatos = documentos.filter(doc =>
    doc.tipo === "application/pdf" || /\.pdf$/i.test(doc.nome || doc.key),
  );
  if (hashTermo) return candidatos.find(doc => doc.categoria === "termo-fomento" && doc.sha256 === hashTermo);
  const tipoBusca = normalizar(tipo);
  candidatos = candidatos.filter(doc => {
    const nome = normalizar(doc.nome || "");
    if (!nome.includes(`TERMO DE ${tipoBusca}`) && !(tipoBusca === "FOMENTO" && doc.categoria === "termo-fomento")) return false;
    const numero = nome.match(/\b(\d{1,5})\s*[/.-]\s*(20\d{2})\b/);
    return esperado ? !!numero && Number(numero[1]) === Number(esperado[1]) && numero[2] === esperado[2]
      : !termo && !!numero && numero[2] === inicio.slice(0, 4);
  });
  return candidatos.length === 1 ? candidatos[0] : undefined;
}

export function anexosDoPacote(
  documentosCadastro: string,
  documentos: { competencia: string; extratosJson: string; notasFiscaisJson: string }[],
  relatorios: { anexosJson: string; competencia: string }[],
  filtro: Filtro,
  inventario?: ArquivoChecklist[],
): EntradaZip[] {
  const { inicio, fim } = filtro;
  const dentro = (competencia: string) => competencia >= inicio && competencia <= fim;
  const entradas: EntradaZip[] = [];
  const chaves = new Map<string, { caminho: string; fotos?: string }>();
  const nomes = new Set<string>();
  function reservarNome(nome: string, pasta?: string) {
    const ponto = nome.lastIndexOf(".");
    const titulo = ponto > 0 ? nome.slice(0, ponto) : nome;
    const extensao = ponto > 0 ? nome.slice(ponto) : "";
    const prefixo = pasta ? pasta + "/" : "";
    let caminho = prefixo + nome;
    for (let i = 2; nomes.has(caminho.toLocaleLowerCase("pt-BR")); i++) {
      caminho = `${prefixo}${titulo} (${i})${extensao}`;
    }
    nomes.add(caminho.toLocaleLowerCase("pt-BR"));
    return caminho;
  }
  function adicionar(arquivo: Arquivo, categoria: ArquivoChecklist["categoria"], pasta?: string, de?: string, ate = de) {
    const existente = chaves.get(arquivo.key);
    if (existente) {
      inventario?.push({ key: arquivo.key, ...existente, categoria, inicio: de, fim: ate });
      return;
    }
    const nome = nomeSeguro(arquivo.nome || arquivo.key.split("/").at(-1) || "") || "Arquivo";
    const caminho = reservarNome(nome, pasta);
    const pdf = arquivo.tipo === "application/pdf" || /\.pdf$/i.test(nome) || /\.pdf$/i.test(arquivo.key);
    const fotos = pasta === tecnicos && pdf
      ? reservarNome(`Fotos - ${nome.replace(/\.pdf$/i, "")}.pdf`, fisica) : undefined;
    chaves.set(arquivo.key, { caminho, fotos });
    entradas.push({ caminho, key: arquivo.key, fotos });
    inventario?.push({ key: arquivo.key, caminho, fotos, categoria, inicio: de, fim: ate });
  }

  const termo = identificarTermo(arquivos(documentosCadastro, "associacoes/"), filtro);
  if (termo) adicionar(termo, "termo");
  for (const pasta of [fisica, financeira, notas, tecnicos]) {
    entradas.push({ caminho: pasta + "/", bytes: new Uint8Array() });
  }
  for (const documento of documentos) {
    for (const extrato of arquivos(documento.extratosJson, "associacoes-financeiro/")) {
      const de = mesValido(extrato.competenciaInicio) || documento.competencia;
      const ate = mesValido(extrato.competenciaFim) || documento.competencia;
      if (de <= fim && ate >= inicio) adicionar(extrato, "extrato", financeira, de, ate);
    }
    for (const nota of arquivos(documento.notasFiscaisJson, "associacoes-financeiro/")) {
      const emissao = mesValido(nota.dataEmissao?.slice(0, 7));
      const competencia = categoriaDaNota(nota) === "servico"
        ? competenciaDaNota(nota, documento.competencia) : emissao || competenciaDaNota(nota, documento.competencia);
      if (dentro(competencia)) adicionar(nota, "nota", notas, competencia);
    }
  }

  for (const relatorio of relatorios) {
    for (const anexo of arquivos(relatorio.anexosJson, "prestacoes/")) {
      const nome = normalizar(anexo.nome || "");
      const relatorioOriginal = anexo.importacaoHash || anexo.key.endsWith("/relatorio-historico-original.pdf");
      const relatorioNomeado = /\b(RELATORIO|DIAGNOSTICO)\b/.test(nome) &&
        !/\b(FOTO|FOTOS|ENTREGA DE MUDAS|LISTA|PRESENCA)\b/.test(nome);
      const imagem = /^image\//i.test(anexo.tipo || "") || /\.(jpe?g|png|webp|heic|tiff?)$/i.test(nome);
      const tecnico = !imagem && (relatorioOriginal || relatorioNomeado);
      adicionar(anexo, tecnico ? "relatorio" : imagem ? "imagem" : "fisica", tecnico ? tecnicos : fisica, relatorio.competencia);
    }
  }
  return entradas;
}

export function termoCadastrado(documentos: string, key: string) {
  return arquivos(documentos, "associacoes/").some(doc => doc.key === key &&
    (doc.tipo === "application/pdf" || /\.pdf$/i.test(doc.nome || doc.key)) &&
    (doc.categoria === "termo-fomento" || /TERMO DE (COLABORACAO|FOMENTO)/.test(normalizar(doc.nome || ""))));
}
