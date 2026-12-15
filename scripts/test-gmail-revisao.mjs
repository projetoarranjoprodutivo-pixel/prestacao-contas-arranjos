import assert from "node:assert/strict";
import test from "node:test";
import { arquivosDaMensagem, competenciasDoAnexo, sugerirAnexos } from "../lib/gmail-revisao-candidatos.ts";

const base = {id: "194cdeabc", recebidoEm: "2026-12-10T16:00:00Z",
  from: "Joana Costa <joana@example.org>", labels: ["INBOX"], arquivos: []};
const pendencia = {id: 1, nome: "Joana Costa", email: "joana@example.org",
  associacao: "ASSOC TESTE", vinculos: ["ASSOC TESTE"], tipos: ["nota", "prestacao"]};
const revisar = (arquivos, msg = base, itens = [pendencia]) =>
  sugerirAnexos({...msg, arquivos}, itens.map(p => ({...p, tipos: [...p.tipos]})), "2026-11");

test("nota fiscal PDF/XML com competência de novembro fica aguardando revisão", () => {
  const itens = revisar(["Nota fiscal Novembro 2026.pdf", "NF_11-2026.xml"]);
  assert.deepEqual(itens.map(c => c.tipo), ["nota", "nota"]);
  assert.ok(itens.every(c => c.observacao.includes("Confirme os dados")));
});
test("nome copiado de setembro nunca confirma a competência de novembro", () => {
  const [item] = revisar(["Relatório setembro de 2026 - Joana.docx"]);
  assert.equal(item.tipo, "prestacao");
  assert.match(item.observacao, /Competência não confirmada/);
});
test("assunto mencionando nota não transforma relatório em nota", () => {
  const comAssunto = {...base, subject: "NOTA FISCAL JÁ ENVIADA"};
  assert.deepEqual(revisar(["RelatorioMensal_Joana_11-2026.pdf"], comAssunto).map(c => c.tipo), ["prestacao"]);
});
test("correspondência de outro ano, sem anexo, enviada ou remetente diferente não entra", () => {
  assert.deepEqual(revisar(["Relatorio 11-2025.pdf"]), []);
  assert.deepEqual(revisar([]), []);
  assert.deepEqual(revisar(["NF_11-2026.pdf"], {...base, labels: ["SENT"]}), []);
  assert.deepEqual(revisar(["NF_11-2026.pdf"], {...base, from: "Joana Costa <terceiro@example.org>"}), []);
});
test("email compartilhado é ambíguo; nome apontando outro vínculo não entra no recorte", () => {
  assert.deepEqual(revisar(["NF_11-2026.pdf"], base, [pendencia, {...pendencia, id: 2}]), []);
  const vinculos = ["ASSOC TESTE", "OUTRA ENTIDADE"];
  assert.deepEqual(revisar(["NF_11-2026_OUTRA_ENTIDADE.pdf"], base, [{...pendencia, vinculos}]), []);
  assert.match(revisar(["NF_11-2026.pdf"], base, [{...pendencia, vinculos}])[0].observacao, /Associação não identificada/);
});
test("filenames aninhados são lidos sem bytes; partes vazias e mensagens anexadas não contam", () => {
  assert.deepEqual(arquivosDaMensagem({parts: [{mimeType: "multipart/mixed", parts: [
    {filename: "NF.pdf", body: {size: 16}}, {filename: "sem-bytes.pdf", body: {size: 0}},
    {mimeType: "message/rfc822", parts: [{filename: "outro.pdf", body: {size: 16}}]},
  ]}]}), ["NF.pdf"]);
  assert.deepEqual(competenciasDoAnexo("Relatório Novembro2026.pdf"), ["2026-11"]);
});

test("o mesmo remetente com múltiplos vínculos conserva associação, competência e tipo", () => {
  const vinculos = ["ASSOC TESTE", "OUTRA ENTIDADE"];
  const grupos = [{...pendencia, vinculos}, {...pendencia, vinculos, associacao: "OUTRA ENTIDADE"}];
  const itens = revisar(["NF_11-2026_OUTRA_ENTIDADE.pdf"], base, grupos);
  assert.deepEqual(itens.map(({associacao, competencia, tipo}) => [associacao, competencia, tipo]),
    [["OUTRA ENTIDADE", "2026-11", "nota"]]);
  assert.equal(revisar(["NF_11-2026.pdf"], base, grupos).length, 2);
});
