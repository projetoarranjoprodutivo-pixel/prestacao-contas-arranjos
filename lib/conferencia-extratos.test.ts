import test from "node:test";
import assert from "node:assert/strict";
import { conciliarSaidas, lerSaidas, localizarPossiveisDuplicidades, type NotaParaConferencia } from "./conferencia-extratos";

const nota = (key: string, campos: Partial<NotaParaConferencia> = {}): NotaParaConferencia => ({
  key, nome: key + ".pdf", prestador: "Empresa Exemplo", cnpjPrestador: "11.222.333/0001-81",
  numero: "28", competencia: "2026-10", centavos: 520_000, ...campos,
});

test("preserva página e lançamento do PDF, sem incluir crédito e operação interna", () => {
  const leitura = lerSaidas("[PÁGINA 2]\n11/10/2026 PIX ENVIADO Empresa Exemplo 5.200,00 D\n11/10/2026 PIX RECEBIDO Outro 20,00 C\n[PÁGINA 3]\n12/10/2026 Resgate fundo de investimento 30,00 D\n12/10/2026 PAGAMENTO Outro 40,00 D", "2026-10");
  assert.deepEqual(leitura.saidas, [
    { data: "2026-10-11", descricao: "PIX ENVIADO Empresa Exemplo", centavos: 520_000, pagina: 2 },
    { data: "2026-10-12", descricao: "PAGAMENTO Outro", centavos: 4_000, pagina: 3 },
  ]);
});

test("diferencia pagamento sem nota e sugestão de outro mês, sem vincular", () => {
  const notas = [nota("evidencia", { competencia: "2026-09" })];
  const {lancamentos, vinculadas} = conciliarSaidas([
    { data: "2026-10-11", descricao: "PIX ENVIADO Empresa Exemplo", centavos: 520_000 },
    { data: "2026-10-12", descricao: "Pagamento Genérico", centavos: 4_000 },
  ], notas);
  assert.equal(lancamentos[0].situacao, "revisar");
  assert.equal(lancamentos[0].candidatas[0].key, "evidencia");
  assert.equal(lancamentos[1].situacao, "sem-valor");
  assert.equal(vinculadas.size, 0);
});

test("sinaliza duplicidade entre competências distintas e não agrupa número igual de outro CNPJ", () => {
  const grupos = localizarPossiveisDuplicidades([
    nota("pdfA", { numero: "000.028" }),
    nota("pdfB", { competencia: "2026-11" }),
    nota("outro-fornecedor", { cnpjPrestador: "44.555.666/0001-09" }),
    nota("id-ausente", { cnpjPrestador: undefined }),
  ]);
  assert.deepEqual(grupos.map(grupo => grupo.notas.map(item => item.key)), [["pdfA", "pdfB"]]);
});

test("detecta mesma chave fiscal ou arquivo e não conta duas vezes a mesma referência", () => {
  const chaveNfe = "1".repeat(44);
  const sha256 = "f".repeat(64);
  const notas = [
    nota("a", { chaveNfe, sha256, numero: "" }), nota("a", { chaveNfe, sha256, numero: "" }),
    nota("b", { chaveNfe, sha256, numero: "", centavos: null }),
  ];
  const grupos = localizarPossiveisDuplicidades(notas);
  assert.equal(grupos.length, 1);
  assert.deepEqual(grupos[0].motivos, ["Mesmo arquivo (SHA-256)", "Mesma chave de acesso da NF-e"]);
  assert.deepEqual(grupos[0].notas.map(item => item.key), ["a", "b"]);
});
