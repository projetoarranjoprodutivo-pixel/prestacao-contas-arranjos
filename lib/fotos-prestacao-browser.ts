import {
  degrees, drawImage, PDFDocument, PDFObjectCopier, PDFPage, PDFRawStream,
  StandardFonts, rgb,
} from "pdf-lib";
import { dimensao, imagensPdf } from "@/lib/imagens-incorporadas-pdf";

// Processa um relatório por vez no navegador, junto ao download do ZIP.
export async function extrairFotosPrestacao(arquivo: ArrayBuffer) {
  const origem = await PDFDocument.load(arquivo);
  const visitados = new Set<PDFRawStream>();
  const saida = await PDFDocument.create();
  const copiar = PDFObjectCopier.for(origem.context, saida.context);
  let pagina: PDFPage | undefined;
  let fonte;
  let quantidade = 0;
  for (const [indice, folha] of origem.getPages().entries()) {
    for (const foto of imagensPdf(folha.node.Resources(), visitados)) {
      if (quantidade % 2 === 0) {
        fonte ??= await saida.embedFont(StandardFonts.HelveticaBold);
        pagina = saida.addPage([595.28, 841.89]);
        pagina.drawText("REGISTROS FOTOGRÁFICOS", {
          x: 42, y: 787, size: 14, font: fonte, color: rgb(0.02, 0.28, 0.19),
        });
      }
      const largura = dimensao(foto, "Width"), altura = dimensao(foto, "Height");
      const escala = Math.min(511 / largura, 314 / altura);
      const width = largura * escala, height = altura * escala;
      const topo = quantidade % 2 ? 393 : 753;
      const nome = pagina!.node.newXObject("Foto", saida.context.register(copiar.copy(foto)));
      pagina!.pushOperators(...drawImage(nome, {
        x: (595.28 - width) / 2, y: topo - height,
        width, height, rotate: degrees(0), xSkew: degrees(0), ySkew: degrees(0),
      }));
      pagina!.drawText(`Página ${indice + 1} do relatório original`, {
        x: 42, y: topo - height - 15, size: 9, font: fonte,
      });
      quantidade++;
    }
  }
  return quantidade ? saida.save() : null;
}
