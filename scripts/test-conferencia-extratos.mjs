import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import ts from 'typescript';
import React from 'react';
import jsxRuntime from 'react/jsx-runtime';
import { renderToStaticMarkup } from 'react-dom/server';

function carregar(path, imports = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, {
    exports, require: name => {
      if (name === 'react/jsx-runtime') return jsxRuntime;
      if (!(name in imports)) throw new Error('Import não previsto no teste: ' + name);
      return imports[name];
    }, Intl, Map, Set,
  }, { filename: path });
  return exports;
}

const moeda = carregar('lib/moeda.ts');
const biblioteca = carregar('lib/conferencia-extratos.ts', { './moeda': moeda });
const extratos = [{ key: 'extrato-sintetico', nome: 'Extrato de teste' }, { key: 'outro-extrato', nome: 'Segundo extrato' }];
const dados = {
  associacao: 'Associação fictícia', inicio: '2026-10', fim: '2026-11', extratos,
  notas: [
    { key: 'nota-pdf-10', nome: 'Nota A', prestador: 'Serviço Exemplo', numero: '028', competencia: '2026-10', centavos: 500_000, cnpjPrestador: '11.222.333/0001-81' },
    { key: 'nota-pdf-11', nome: 'Nota B', prestador: 'Serviço Exemplo', numero: '28', competencia: '2026-11', centavos: 500_000, cnpjPrestador: '11.222.333/0001-81' },
    { key: 'nota-revisao', nome: 'Nota C', prestador: 'Outra Empresa', numero: '29', competencia: '2026-11', centavos: 400_000, cnpjPrestador: '11.222.333/0001-81' },
  ],
};
const saidas = [
  { data: '2026-10-15', descricao: 'PIX ENVIADO Outra Empresa', centavos: 400_000, documento: extratos[0], lancamento: 'l1', pagina: 2 },
  { data: '2026-10-17', descricao: 'PIX ENVIADO Fornecedor Externo', centavos: 40_000, documento: extratos[0], lancamento: 'l2', pagina: 3 },
];
function render(estados, props = dados) {
  let indice = 0;
  const react = { useState: inicial => [estados[indice++] ?? inicial, () => {}], useMemo: computar => computar(), useRef: inicial => ({ current: inicial }) };
  const { default: Conferencia } = carregar('app/admin/conferencia-extratos/conferencia.tsx', {
    react, '@/lib/conferencia-extratos': biblioteca,
  });
  return renderToStaticMarkup(React.createElement(Conferencia, props));
}

const inicial = render([]);
assert.match(inicial, /Confira os extratos para identificar/);
assert.match(inicial, /Possíveis notas duplicadas \(1\)/);
assert.doesNotMatch(inicial, /Notas sem pagamento identificado ou a revisar/);
const lido = render(['extrato-sintetico', saidas, '', false, true]);
assert.match(lido, /Resultados apenas do extrato selecionado/);
assert.match(lido, /Pagamentos sem nota identificada ou a revisar \(2\)/);
assert.match(lido, /Notas sem pagamento identificado ou a revisar \(3\)/);
assert.match(lido, /Possíveis notas duplicadas \(1\)/);
assert.match(lido, /extrato-sintetico#page=2/);
assert.match(lido, /extrato-sintetico#page=3/);
assert.match(lido, /key=nota-revisao/);
assert.match(lido, /Nenhuma nota com esse valor no período/);
assert.match(lido, /Correspondência possível; conferir/);
const zerado = render(['extrato-sintetico', [], '', false, true]);
assert.match(zerado, /Saídas identificadas<\/dt><dd[^>]*>R\$\s0,00</);
assert.match(zerado, /Pagamentos sem nota identificada ou a revisar \(0\)/);
console.log('OK: tela Conferência renderiza os três grupos, links, leitura parcial e extrato zerado.');

const todas = '__todos_extratos__';
const candidata = { ...saidas[0], data: '2026-11-15' };
const unica = render([todas, [candidata], '', false, true]);
assert.match(unica, /Vincular sugestão/);
assert.match(unica, /Escolher outra nota/);
assert.match(unica, /key=nota-revisao/);
assert.doesNotMatch(render([todas, [saidas[0]], '', false, true]), /Vincular sugestão/);
const selecionado = render([extratos[0].key, [candidata], '', false, true]);
assert.match(selecionado, /Vincular sugestão/);
assert.match(selecionado, /Resultados apenas do extrato selecionado/);
const duplicada = { ...candidata, descricao: 'PIX ENVIADO Serviço Exemplo 11.222.333/0001-81', centavos: 500_000 };
const alertaDuplicada = render([todas, [duplicada], '', false, true]);
assert.doesNotMatch(alertaDuplicada, /Vincular sugestão/);
assert.match(alertaDuplicada, /Possível nota duplicada. Confira antes de vincular/);
console.log('OK: ação rápida somente para sugestão inequívoca inclusive no extrato selecionado; nota e opção manual continuam visíveis.');
const exemplo = render([extratos[0].key, [{...saidas[0], data: '2026-03-18', descricao: 'PIX ENVIADO Prestador Fictício', centavos: 520_000}], '', false, true], {
  ...dados, inicio: '2026-03', fim: '2026-03', extratos: [extratos[0]],
  notas: [{ key: 'nota-marco-ficticia', nome: 'Nota de teste', numero: '123', prestador: 'Prestador Fictício', competencia: '2026-03', centavos: 520_000 }],
});
assert.match(exemplo, /18\/03\/2026/);
assert.match(exemplo, /5\.200,00/);
assert.match(exemplo, /key=nota-marco-ficticia/);
assert.match(exemplo, /Vincular sugestão/);
