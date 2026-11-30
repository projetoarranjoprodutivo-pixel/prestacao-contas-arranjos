import { PDFDict, PDFName, PDFNumber, PDFRawStream } from "pdf-lib";

export function* imagensPdf(recursos: PDFDict | undefined, visitados: Set<PDFRawStream>): Generator<PDFRawStream> {
  const objetos = recursos?.lookupMaybe(PDFName.of("XObject"), PDFDict);
  if (!objetos) return;
  for (const [nome] of objetos.entries()) {
    const objeto = objetos.lookup(nome);
    if (!(objeto instanceof PDFRawStream) || visitados.has(objeto)) continue;
    visitados.add(objeto);
    const tipo = objeto.dict.get(PDFName.of("Subtype"));
    if (tipo === PDFName.of("Image")) {
      const largura = dimensao(objeto, "Width"), altura = dimensao(objeto, "Height");
      if (largura >= 240 && altura >= 160) yield objeto;
    } else if (tipo === PDFName.of("Form")) {
      yield* imagensPdf(objeto.dict.lookupMaybe(PDFName.of("Resources"), PDFDict), visitados);
    }
  }
}

export function dimensao(objeto: PDFRawStream, chave: string) {
  return objeto.dict.lookupMaybe(PDFName.of(chave), PDFNumber)?.asNumber() ?? 0;
}

