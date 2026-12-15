import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";

const raiz = path.resolve(import.meta.dirname, "..");
const modulos = new Map();
let autorizado = false;
let acessosModelos = 0;
let podeGerar = false;
const acessosBucket = [];
const cadastro = { id: 1, nome: "ASSOCIACAO TESTE", documentosJson: "[]", cnpj: "" };
const extrato = { key: "associacoes-financeiro/extrato.pdf", nome: "extrato.pdf", competenciaInicio: "2026-11", competenciaFim: "2026-12" };
const nota = { key: "associacoes-financeiro/nota.pdf", nome: "nota.pdf", dataEmissao: "2026-12-07" };
const relatorio = { key: "prestacoes/relatorio.pdf", nome: "Relatório técnico.pdf" };
const imagem = { key: "prestacoes/imagem.png", nome: "imagem.png" };
const documentos = [{ competencia: "2026-12", extratosJson: JSON.stringify([extrato]), notasFiscaisJson: JSON.stringify([nota]) }];
const relatorios = [{ competencia: "2026-11", anexosJson: JSON.stringify([relatorio, imagem]) }];

const env = {
  DB: { prepare: () => ({ first: async () => null }) },
  ASSETS: { fetch: async () => {
    acessosModelos++;
    assert.equal(podeGerar, true, "Não deve ler modelos durante a conferência");
    return new Response(new Uint8Array([1, 2, 3]));
  } },
  BUCKET: { get: async key => {
    acessosBucket.push(key);
    if (key === extrato.key) return null;
    if (key === imagem.key) throw new Error("Falha temporária de leitura");
    return new ReadableStream();
  } },
};
const db = {
  query: { associacoes: { findFirst: async () => cadastro } },
  select: colunas => ({ from: () => ({ where: () =>
    "anexosJson" in colunas ? Promise.resolve(relatorios) : { orderBy: async () => documentos },
  }) }),
};
const colunas = new Proxy({}, { get: (_alvo, coluna) => coluna });
const simulados = {
  "cloudflare:workers": { env },
  "@/db": { getDb: () => db },
  "@/db/schema": { associacoes: colunas, documentosAssociacao: colunas, prestacoes: colunas },
  "@/lib/admin": { getAderesOrAdminUser: async () => autorizado },
  "@/lib/fomento-aderes": { baseFomento: () => null },
  "@/lib/prestacao-final-dados": { dadosPrestacaoFinal: () => ({ campos: {}, tabelas: [] }) },
  "@/lib/prestacao-final-word": {
    modelosPrestacaoFinal: [["oficio", "Oficio"]], preencherModeloWord: bytes => bytes,
  },
};

function carregar(caminho) {
  const arquivo = path.join(raiz, caminho) + ".ts";
  if (modulos.has(arquivo)) return modulos.get(arquivo);
  const modulo = { exports: {} };
  modulos.set(arquivo, modulo.exports);
  const importar = createRequire(arquivo);
  const js = ts.transpileModule(fs.readFileSync(arquivo, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInThisContext(`(function(exports, require, module){${js}\n})`, { filename: arquivo })(
    modulo.exports,
    nome => {
      if (simulados[nome]) return simulados[nome];
      if (nome.startsWith("@/")) return carregar(nome.slice(2));
      if (nome.startsWith(".") && fs.existsSync(path.resolve(path.dirname(arquivo), nome + ".ts"))) {
        return carregar(path.relative(raiz, path.resolve(path.dirname(arquivo), nome)));
      }
      return importar(nome);
    },
    modulo,
  );
  return modulo.exports;
}

(async () => {
  const { POST } = carregar("app/api/admin/prestacao-associacao/oficios/route");
  const entrada = { conferir: true, associacao: cadastro.nome, inicio: "2026-11", fim: "2026-12", tipo: "" };
  const enviar = dados => POST(new Request("https://exemplo.teste/api/admin/prestacao-associacao/oficios", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(dados),
  }));
  assert.equal((await enviar(entrada)).status, 403);
  assert.equal(acessosBucket.length, 0);
  autorizado = true;
  assert.equal((await enviar({ ...entrada, inicio: "2026-13" })).status, 400);
  const resposta = await enviar(entrada);
  assert.equal(resposta.status, 200);
  assert.equal(resposta.headers.get("Cache-Control"), "private, no-store");
  const checklist = await resposta.json();
  assert.equal(checklist.associacao, cadastro.nome);
  assert.deepEqual(checklist.meses.map(m => [m.competencia, m.totais.extrato, m.totais.nota, m.totais.relatorio, m.totais.imagem, m.relatoriosComExtracao]), [
    ["2026-11", 1, 0, 1, 1, 1], ["2026-12", 1, 1, 0, 0, 0],
  ]);
  assert.equal(checklist.arquivos.find(a => a.categoria === "extrato").situacao, "indisponivel");
  assert.equal(checklist.arquivos.find(a => a.categoria === "relatorio").situacao, "localizado");
  assert.equal(checklist.arquivos.find(a => a.categoria === "imagem").situacao, "nao_verificado");
  assert.equal(checklist.arquivos.some(a => "key" in a || "fotos" in a), false);
  assert.equal(acessosModelos, 0);
  assert.equal(acessosBucket.length, 4);

  podeGerar = true;
  const geracao = await enviar({ ...entrada, conferir: false });
  assert.equal(geracao.status, 200);
  const manifesto = await geracao.json();
  assert.equal(manifesto.nome, "Prestacao_Final_ASSOCIACAO-TESTE_2026-11_2026-12.zip");
  assert.equal(manifesto.arquivos.find(a => a.caminho.endsWith(".docx")).base64, "AQID");
  assert.equal(manifesto.arquivos.filter(a => a.url).length, 4);
  assert.equal(acessosModelos, 1);
  assert.equal(acessosBucket.length, 4);

  const { anexosDoPacote } = carregar("lib/prestacao-final-pacote");
  const entradas = anexosDoPacote("[]", documentos, relatorios, { ...entrada, termo: "" });
  assert.deepEqual(entradas.filter(a => "key" in a).map(a => a.key).sort(),
    [extrato.key, nota.key, relatorio.key, imagem.key].sort());
  const { montarChecklistPrestacao } = carregar("lib/prestacao-final-preflight");
  let lidas = 0;
  const varios = Array.from({ length: 24 }, (_, i) => ({
    key: `f${i}`, caminho: `r${i}`, categoria: "relatorio", inicio: "2026-11", fim: "2026-11",
  }));
  const limitado = await montarChecklistPrestacao(entrada, varios, async () => { lidas++; return true; });
  assert.equal(lidas, 20);
  assert.equal(limitado.arquivos.filter(a => a.situacao === "nao_verificado").length, 4);
  console.log("OK: acesso restrito, inventário do ZIP, cobertura por competência, indisponíveis e limite de consultas.");
})().catch(erro => { console.error(erro); process.exitCode = 1; });
