import { strToU8, zipSync } from "fflate";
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
type Entrada = { caminho: string; bytes: Uint8Array } | { caminho: string; key: string };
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
  relatorios: { anexosJson: string }[],
  filtro: Filtro,
): Entrada[] {
  const { inicio, fim } = filtro;
  const dentro = (competencia: string) => competencia >= inicio && competencia <= fim;
  const entradas: Entrada[] = [];
  const chaves = new Set<string>();
  const nomes = new Set<string>();
  function adicionar(arquivo: Arquivo, pasta?: string) {
    if (chaves.has(arquivo.key)) return;
    chaves.add(arquivo.key);
    const nome = nomeSeguro(arquivo.nome || arquivo.key.split("/").at(-1) || "") || "Arquivo";
    const ponto = nome.lastIndexOf(".");
    const titulo = ponto > 0 ? nome.slice(0, ponto) : nome;
    const extensao = ponto > 0 ? nome.slice(ponto) : "";
    const prefixo = pasta ? pasta + "/" : "";
    let caminho = prefixo + nome;
    for (let i = 2; nomes.has(caminho.toLocaleLowerCase("pt-BR")); i++) {
      caminho = `${prefixo}${titulo} (${i})${extensao}`;
    }
    nomes.add(caminho.toLocaleLowerCase("pt-BR"));
    entradas.push({ caminho, key: arquivo.key });
  }

  const termo = identificarTermo(arquivos(documentosCadastro, "associacoes/"), filtro);
  if (termo) adicionar(termo);
  for (const pasta of [fisica, financeira, notas, tecnicos]) {
    entradas.push({ caminho: pasta + "/", bytes: new Uint8Array() });
  }
  for (const documento of documentos) {
    for (const extrato of arquivos(documento.extratosJson, "associacoes-financeiro/")) {
      const de = mesValido(extrato.competenciaInicio) || documento.competencia;
      const ate = mesValido(extrato.competenciaFim) || documento.competencia;
      if (de <= fim && ate >= inicio) adicionar(extrato, financeira);
    }
    for (const nota of arquivos(documento.notasFiscaisJson, "associacoes-financeiro/")) {
      const emissao = mesValido(nota.dataEmissao?.slice(0, 7));
      const competencia = categoriaDaNota(nota) === "servico"
        ? competenciaDaNota(nota, documento.competencia) : emissao || competenciaDaNota(nota, documento.competencia);
      if (dentro(competencia)) adicionar(nota, notas);
    }
  }

  for (const relatorio of relatorios) {
    for (const anexo of arquivos(relatorio.anexosJson, "prestacoes/")) {
      const nome = normalizar(anexo.nome || "");
      const relatorioOriginal = anexo.importacaoHash || anexo.key.endsWith("/relatorio-historico-original.pdf");
      const relatorioNomeado = /\b(RELATORIO|DIAGNOSTICO)\b/.test(nome) &&
        !/\b(FOTO|FOTOS|ENTREGA DE MUDAS|LISTA|PRESENCA)\b/.test(nome);
      adicionar(anexo, relatorioOriginal || relatorioNomeado ? tecnicos : fisica);
    }
  }
  return entradas;
}

export function gerarZipPrestacao(
  entradas: Entrada[],
  abrir: (key: string) => Promise<ArrayBuffer | null>,
) {
  async function* produzir() {
    const diretorio: Uint8Array[] = [];
    const indisponiveis: string[] = [];
    const limiteZip32 = 0xffffffff;
    let deslocamento = 0;
    let tamanhoDiretorio = 0;

    function empacotar(caminho: string, bytes: Uint8Array) {
      // zipSync grava CRC e tamanhos no cabeçalho local. Mantemos no máximo um
      // comprovante em memória e guardamos apenas os registros do diretório.
      const arquivo = zipSync({ [caminho]: bytes }, { level: 0, attrs: caminho.endsWith("/") ? 0x10 : 0 });
      const fim = arquivo.length - 22;
      const metadados = new DataView(arquivo.buffer, arquivo.byteOffset + fim, 22);
      const inicioDiretorio = metadados.getUint32(16, true);
      const registro = arquivo.slice(inicioDiretorio, fim);
      if (diretorio.length >= 0xfffe || deslocamento + inicioDiretorio + tamanhoDiretorio + registro.length + 22 >= limiteZip32) {
        throw new Error("O pacote ultrapassa o limite do formato ZIP.");
      }
      new DataView(registro.buffer, registro.byteOffset, registro.byteLength).setUint32(42, deslocamento, true);
      diretorio.push(registro);
      tamanhoDiretorio += registro.length;
      deslocamento += inicioDiretorio;
      return arquivo.subarray(0, inicioDiretorio);
    }

    for (const entrada of entradas) {
      if ("bytes" in entrada) {
        yield empacotar(entrada.caminho, entrada.bytes);
        continue;
      }
      const arquivo = await abrir(entrada.key);
      if (arquivo) yield empacotar(entrada.caminho, new Uint8Array(arquivo));
      else indisponiveis.push(entrada.caminho);
    }

    if (indisponiveis.length) {
      yield empacotar("Arquivos_indisponiveis.txt", strToU8(
        "Arquivos cadastrados cujo conteúdo não foi encontrado:\n\n" + indisponiveis.join("\n"),
      ));
    }
    yield* diretorio;
    const fim = new Uint8Array(22);
    const registroFinal = new DataView(fim.buffer);
    registroFinal.setUint32(0, 0x06054b50, true);
    registroFinal.setUint16(8, diretorio.length, true);
    registroFinal.setUint16(10, diretorio.length, true);
    registroFinal.setUint32(12, tamanhoDiretorio, true);
    registroFinal.setUint32(16, deslocamento, true);
    yield fim;
  }
  const partes = produzir();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const parte = await partes.next();
      if (parte.done) controller.close();
      else controller.enqueue(parte.value);
    },
    async cancel() {
      await partes.return(undefined);
    },
  });
}
