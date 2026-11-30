import { strToU8, zipSync } from "fflate";

export type EntradaZip = { caminho: string; bytes: Uint8Array } | { caminho: string; key: string; fotos?: string };

export function gerarZipPrestacao(
  entradas: EntradaZip[],
  abrir: (key: string) => Promise<ArrayBuffer | null>,
  extrairFotos?: (arquivo: ArrayBuffer) => Promise<Uint8Array | null>,
) {
  async function* produzir() {
    const diretorio: Uint8Array[] = [];
    const indisponiveis: string[] = [];
    const fotosIndisponiveis: string[] = [];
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
      if (!arquivo) {
        indisponiveis.push(entrada.caminho);
        continue;
      }
      yield empacotar(entrada.caminho, new Uint8Array(arquivo));
      if (entrada.fotos && extrairFotos) {
        let fotos: Uint8Array | null = null;
        try { fotos = await extrairFotos(arquivo); }
        catch { fotosIndisponiveis.push(entrada.caminho); }
        if (fotos) yield empacotar(entrada.fotos, fotos);
      }
    }

    if (indisponiveis.length) {
      yield empacotar("Arquivos_indisponiveis.txt", strToU8(
        "Arquivos cadastrados cujo conteúdo não foi encontrado:\n\n" + indisponiveis.join("\n"),
      ));
    }
    if (fotosIndisponiveis.length) {
      yield empacotar("Fotos_nao_extraidas.txt", strToU8(
        "As imagens destes PDFs não puderam ser extraídas. Consulte os relatórios originais no ZIP:\n\n" +
        fotosIndisponiveis.join("\n"),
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
