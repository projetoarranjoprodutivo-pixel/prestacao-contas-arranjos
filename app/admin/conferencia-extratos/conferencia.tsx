"use client";

import { useMemo, useRef, useState } from "react";
import { conciliarSaidas, lerSaidas, localizarPossiveisDuplicidades, type NotaParaConferencia, type Saida } from "@/lib/conferencia-extratos";

type Documento = {key: string; nome: string};
type Debito = Saida & {documento: Documento; lancamento: string};
const TODOS_EXTRATOS = "__todos_extratos__";

type Nota = NotaParaConferencia;
type Vinculo = {extrato: string; lancamento: string; nota: string; centavos: number};
const endpoint = "/api/admin/conferencia-extratos/vinculos";

function identificarLancamentos(saidas: Saida[]) {
  const ocorrencias = new Map<string, number>();
  return saidas.map(saida => {
    const base = JSON.stringify([saida.data, saida.descricao, saida.centavos]);
    const numero = (ocorrencias.get(base) ?? 0) + 1;
    ocorrencias.set(base, numero);
    return `${base}:${numero}`;
  });
}

const moeda = new Intl.NumberFormat("pt-BR", {style: "currency", currency: "BRL"});
const reais = (centavos: number) => moeda.format(centavos / 100);
const href = (key: string, pagina?: number) => "/api/admin/documentos-associacao/arquivo?key=" + encodeURIComponent(key) + (pagina ? "#page=" + pagina : "");
const dataBR = (data: string) => data.split("-").reverse().join("/");
const link = "font-semibold text-emerald-900 underline";

export default function Conferencia({associacao, inicio, fim, extratos, notas}: {associacao: string; inicio: string; fim: string; extratos: Documento[]; notas: Nota[]}) {
  const [extrato, escolher] = useState(extratos.length > 1 ? TODOS_EXTRATOS : extratos[0]?.key || "");
  const [saidas, setSaidas] = useState<Debito[] | null>(null);
  const [mensagem, avisar] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [lido, setLido] = useState(false);
  const [progresso, setProgresso] = useState("");

  const [vinculos, setVinculos] = useState<Vinculo[]>([]);
  const [editar, setEditar] = useState<number | null>(null);
  const [notaEscolhida, setNotaEscolhida] = useState("");
  const [gravando, setGravando] = useState(false);
  const enviando = useRef(false);
  const [mensagemVinculo, setMensagemVinculo] = useState("");
  const [retornoRapido, setRetornoRapido] = useState<{indice: number; mensagem: string} | null>(null);

  async function carregarVinculos(signal?: AbortSignal): Promise<Vinculo[]> {
    const resposta = await fetch(endpoint + "?associacao=" + encodeURIComponent(associacao), {signal});
    if (!resposta.ok) throw new Error("Não foi possível carregar os vínculos manuais.");
    return resposta.json();
  }

  async function gravarVinculo(nota: string | null, indice = editar, somenteNovo = false) {
    if (indice === null || enviando.current || !debitos[indice]) return;
    const {documento, lancamento, centavos} = debitos[indice];
    enviando.current = true;
    setRetornoRapido(somenteNovo ? {indice, mensagem: "Vinculando…"} : null);
    setGravando(true);
    setMensagemVinculo("");
    try {
      const resposta = await fetch(endpoint, {
        method: "POST", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({associacao, extrato: documento.key, lancamento, nota, centavos, somenteNovo}),
      });
      if (!resposta.ok) {
        const dados = await resposta.json().catch(() => null) as {message?: string} | null;
        if (resposta.status === 409) await carregarVinculos().then(setVinculos).catch(() => {});
        throw new Error(dados?.message || "Não foi possível salvar o vínculo.");
      }
      setVinculos(await carregarVinculos());
      setEditar(null);
      if (somenteNovo) setRetornoRapido({indice, mensagem: "Nota vinculada."});
      else setMensagemVinculo(nota ? "Vínculo salvo." : "Vínculo removido.");
    } catch (erro) {
      const mensagem = erro instanceof Error ? erro.message : "Falha ao salvar o vínculo.";
      if (somenteNovo) setRetornoRapido({indice, mensagem});
      else setMensagemVinculo(mensagem);
    } finally {
      enviando.current = false;
      setGravando(false);
    }
  }

  async function ler() {
    setRetornoRapido(null);
    setOcupado(true);
    setEditar(null);
    setMensagemVinculo("");
    setSaidas(null);
    setLido(false);
    avisar("");
    try {
      const {lerTextoRelatorioPdf} = await import("@/lib/leitura-pdf-browser");
      const resultados: Debito[] = [];
      const avisos: string[] = [];
      for (const [indiceArquivo, documento] of selecionados.entries()) {
        if (todos) setProgresso(`Lendo ${indiceArquivo + 1} de ${selecionados.length}: ${documento.nome}`);
        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 60000);
        try {
          const resposta = await fetch(href(documento.key), {signal: controller.signal});
          if (!resposta.ok) throw new Error("Arquivo indisponível.");
          const blob = await resposta.blob();
          if (blob.type !== "application/pdf") throw new Error("Selecione um PDF com texto pesquisável.");
          const texto = await lerTextoRelatorioPdf(new File([blob], documento.nome), controller.signal, () => {});
          const leitura = lerSaidas(texto, inicio, fim);
          const ids = identificarLancamentos(leitura.saidas);
          resultados.push(...leitura.saidas.map((saida, indice) => ({...saida, documento, lancamento: ids[indice]})));
          if (leitura.linhasSemIndicador) avisos.push(`${documento.nome}: ${leitura.linhasSemIndicador} linha(s) com valores sem classificação.`);
          if (!leitura.saidas.length) avisos.push(`${documento.nome}: nenhum débito identificado no período.`);
        } catch (erro) {
          throw new Error(`${documento.nome}: ${controller.signal.aborted ? "Tempo de leitura excedido." : erro instanceof Error ? erro.message : "Não foi possível ler o arquivo."}`);
        } finally {
          window.clearTimeout(timeout);
        }
      }
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 60000);
      try {
        setVinculos(await carregarVinculos(controller.signal));
      } finally {
        window.clearTimeout(timeout);
      }
      if (todos) resultados.sort((a, b) => a.data.localeCompare(b.data));
      setSaidas(resultados);
      setLido(true);
      avisar(avisos.length ? avisos.join(" ") + " Confira os PDFs antes de usar os totais." : "");
    } catch (erro) {
      avisar(erro instanceof Error ? erro.message : "Não foi possível ler os extratos.");
    } finally {
      setProgresso("");
      setOcupado(false);
    }
  }

  const todos = extrato === TODOS_EXTRATOS;
  const selecionados = todos ? extratos : extratos.filter(item => item.key === extrato);
  const debitos = saidas || [];
  const vinculosPorExtrato = useMemo(() => {
    const porExtrato = new Map<string, Map<string, Vinculo>>();
    for (const vinculo of vinculos) {
      const doExtrato = porExtrato.get(vinculo.extrato) ?? new Map<string, Vinculo>();
      doExtrato.set(vinculo.lancamento, vinculo);
      porExtrato.set(vinculo.extrato, doExtrato);
    }
    return porExtrato;
  }, [vinculos]);
  const vinculoDoDebito = (saida: Debito) => vinculosPorExtrato.get(saida.documento.key)?.get(saida.lancamento);
  const valoresVinculados = useMemo(() => {
    const valores = new Map<string, number>();
    for (const vinculo of vinculos) valores.set(vinculo.nota, (valores.get(vinculo.nota) ?? 0) + vinculo.centavos);
    return valores;
  }, [vinculos]);
  const conciliacao = useMemo(() => conciliarSaidas(
    (saidas ?? []).map(saida => vinculosPorExtrato.get(saida.documento.key)?.has(saida.lancamento) ? {...saida, centavos: 0} : saida),
    notas.filter(nota => !valoresVinculados.has(nota.key)),
  ), [saidas, notas, vinculosPorExtrato, valoresVinculados]);
  const duplicidades = useMemo(() => localizarPossiveisDuplicidades(notas), [notas]);
  const notasPossivelmenteDuplicadas = useMemo(() => new Set(duplicidades.flatMap(grupo => grupo.notas.map(nota => nota.key))), [duplicidades]);
  const pagamentosParaRevisar = lido ? debitos.flatMap((saida, indice) => {
    if (vinculoDoDebito(saida)) return [];
    const resultado = conciliacao.lancamentos[indice];
    return resultado.situacao !== "vinculada" ? [{saida, indice, resultado}] : [];
  }) : [];
  const origensPorNota = new Map<string, {saida: Debito; indice: number}[]>();
  for (const {saida, indice, resultado} of pagamentosParaRevisar) {
    for (const nota of resultado.candidatas) {
      const origens = origensPorNota.get(nota.key) ?? [];
      origens.push({saida, indice});
      origensPorNota.set(nota.key, origens);
    }
  }
  const notasParaRevisar = lido ? notas.filter(nota => {
    if (nota.centavos === null) return true;
    const manual = valoresVinculados.get(nota.key);
    return manual === undefined ? !conciliacao.vinculadas.has(nota.key) : manual !== nota.centavos;
  }) : [];
  const selecaoParcial = selecionados.length < extratos.length;
  const notaPorChave = useMemo(() => new Map(notas.map(nota => [nota.key, nota])), [notas]);
  const emEdicao = editar === null ? undefined : vinculoDoDebito(debitos[editar]);
  const valorEdicao = editar === null ? 0 : debitos[editar].centavos;
  const saldoDisponivel = (nota: Nota) => (nota.centavos ?? 0) - (valoresVinculados.get(nota.key) ?? 0)
    + (emEdicao?.nota === nota.key ? emEdicao.centavos : 0);
  const totalDebitos = debitos.reduce((total, saida) => total + saida.centavos, 0);
  const totalNotas = notas.reduce((total, nota) => total + (nota.centavos ?? 0), 0);
  const cabecalho = "bg-slate-100 text-left";
  return <section className="space-y-5 rounded-xl border bg-white p-4">
    <div className="flex flex-wrap items-end gap-3">
      <label className="grid gap-1 text-sm font-bold">EXTRATO BANCÁRIO<select value={extrato} disabled={ocupado || gravando} onChange={evento => {escolher(evento.target.value); setRetornoRapido(null); setEditar(null); setMensagemVinculo(""); setSaidas(null); setLido(false); avisar("");}} className="max-w-full rounded-lg border bg-white p-2">
        {!extratos.length && <option value="">Nenhum extrato cadastrado</option>}
        {extratos.length > 1 && <option value={TODOS_EXTRATOS}>Todos os extratos ({extratos.length})</option>}
        {extratos.map(item => <option key={item.key} value={item.key}>{item.nome}</option>)}
      </select></label>
      <button type="button" disabled={!selecionados.length || ocupado || gravando} onClick={() => void ler()} className="rounded-lg bg-emerald-800 px-4 py-2 font-bold text-white disabled:opacity-50">{ocupado ? (todos ? "LENDO EXTRATOS…" : "LENDO EXTRATO…") : (todos ? "CONFERIR EXTRATOS" : "CONFERIR EXTRATO")}</button>
      {extrato && !todos && <a href={href(extrato)} target="_blank" rel="noreferrer" className="py-2 text-sm font-bold text-emerald-900 underline">ABRIR EXTRATO</a>}
    </div>
    {todos && <p className="text-sm text-slate-700">A conferência soma os lançamentos de cada arquivo. Se os extratos cobrirem períodos sobrepostos, confira se há lançamentos repetidos.</p>}
    {progresso && <p role="status" className="text-sm">{progresso}</p>}
    {mensagem && <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm">{mensagem}</p>}
    <dl className="grid gap-3 sm:grid-cols-3">
      {[["Saídas identificadas", lido ? reais(totalDebitos) : "—"], ["Valor das notas cadastradas", reais(totalNotas)], ["Diferença (saídas − notas)", lido ? reais(totalDebitos - totalNotas) : "—"]].map(([titulo, valor]) => <div key={titulo} className="rounded-lg bg-emerald-50 p-3"><dt className="text-sm">{titulo}</dt><dd className="text-xl font-black">{valor}</dd></div>)}
    </dl>
    <p className="text-sm text-slate-700">A conferência sugere correspondências por favorecido, valor e competência. Só o vínculo manual confirma a associação entre pagamento e nota. A diferença soma os arquivos do filtro e não comprova falta de documento.</p>
    <section aria-labelledby="apurar-diferencas" className="space-y-4 rounded-lg border border-slate-200 bg-slate-50 p-3">
      <h2 id="apurar-diferencas" className="font-bold">APURAR DIFERENÇAS</h2>
      {!lido && <p className="text-sm">{extratos.length ? "Confira os extratos para identificar pagamentos e notas a revisar." : "Sem extratos cadastrados neste período; não é possível verificar os pagamentos."}</p>}
      {lido && selecaoParcial && <p role="status" className="rounded bg-amber-50 p-2 text-sm">Resultados apenas do extrato selecionado. Selecione todos os extratos para revisar o período completo.</p>}
      {lido && <>
        <details open className="rounded border bg-white p-3">
          <summary className="cursor-pointer font-semibold">Pagamentos sem nota identificada ou a revisar ({pagamentosParaRevisar.length})</summary>
          {!pagamentosParaRevisar.length && <p className="mt-2 text-sm">Nenhum pagamento a revisar nos extratos lidos.</p>}
          <ul className="divide-y text-sm">{pagamentosParaRevisar.map(({saida, indice, resultado}) =>
            <li key={indice} className="space-y-1 py-2">
              <p className="break-words">{dataBR(saida.data)} · {saida.descricao || "Lançamento sem descrição"} · <strong>{reais(saida.centavos)}</strong></p>
              <p>{resultado.situacao === "revisar" ? "Correspondência possível; conferir" : resultado.situacao === "sem-identificacao" ? "Há notas com o mesmo valor, mas sem correspondência suficiente" : "Nenhuma nota com esse valor no período"}</p>
              <div className="flex flex-wrap gap-x-3">
                <a className={link} href={href(saida.documento.key, saida.pagina)} target="_blank" rel="noreferrer">Abrir extrato{saida.pagina ? ` (p. ${saida.pagina})` : ""}</a>
                <a className={link} href={`#debito-${indice}`}>Ver lançamento</a>
                {resultado.candidatas.map(nota => <a key={nota.key} className={link} href={href(nota.key)} target="_blank" rel="noreferrer">Abrir nota {nota.numero || nota.nome} · {nota.competencia}</a>)}
              </div>
            </li>
          )}</ul>
        </details>
        <details open className="rounded border bg-white p-3">
          <summary className="cursor-pointer font-semibold">Notas sem pagamento identificado ou a revisar ({notasParaRevisar.length})</summary>
          {!notasParaRevisar.length && <p className="mt-2 text-sm">Nenhuma nota a revisar no filtro aplicado.</p>}
          <ul className="divide-y text-sm">{notasParaRevisar.map(nota => {
            const valorManual = valoresVinculados.get(nota.key);
            const origens = origensPorNota.get(nota.key) ?? [];
            return <li key={nota.key} className="space-y-1 py-2">
              <p><a className={link} href={href(nota.key)} target="_blank" rel="noreferrer">Nota {nota.numero || nota.nome}</a> · {nota.prestador || "Prestador não informado"} · {nota.competencia} · {nota.centavos === null ? "Valor não informado" : reais(nota.centavos)}</p>
              <p>{nota.centavos === null ? "Conferir valor da nota" : valorManual !== undefined ? `Vínculo manual de ${reais(valorManual)}; saldo ${reais(nota.centavos - valorManual)}` : origens.length ? "Correspondência possível; conferir" : "Nenhum pagamento correspondente nos extratos lidos"}</p>
              {origens.map(({saida, indice}) => <p key={indice}>
                <a className={link} href={href(saida.documento.key, saida.pagina)} target="_blank" rel="noreferrer">Abrir extrato{saida.pagina ? ` (p. ${saida.pagina})` : ""}</a>
                {" · "}<a className={link} href={`#debito-${indice}`}>{dataBR(saida.data)} · {reais(saida.centavos)}</a>
              </p>)}
            </li>;
          })}</ul>
        </details>
      </>}
      <details open className="rounded border bg-white p-3">
        <summary className="cursor-pointer font-semibold">Possíveis notas duplicadas ({duplicidades.length})</summary>
        <p className="mt-2 text-sm">Compare os documentos antes de decidir. Nenhuma nota é excluída ou alterada nesta conferência.</p>
        {!duplicidades.length && <p className="mt-2 text-sm">Nenhum grupo suspeito pelos dados cadastrados no filtro.</p>}
        <ul className="divide-y text-sm">{duplicidades.map(grupo => <li key={JSON.stringify(grupo.notas.map(nota => nota.key).sort())} className="space-y-1 py-2">
          <p className="font-semibold">{grupo.motivos.join(" · ")}</p>
          {grupo.notas.map(nota => <p key={nota.key}><a className={link} href={href(nota.key)} target="_blank" rel="noreferrer">Abrir nota {nota.numero || nota.nome}</a> · {nota.prestador || "Prestador não informado"} · {nota.competencia} · {nota.centavos === null ? "Valor não informado" : reais(nota.centavos)}</p>)}
        </li>)}</ul>
      </details>
    </section>
    {mensagemVinculo && <p role="status" className="text-sm font-semibold">{mensagemVinculo}</p>}
    <div id="vincular-lancamento" />
    {editar !== null && <form onSubmit={evento => {evento.preventDefault(); void gravarVinculo(notaEscolhida);}} className="flex flex-wrap items-end gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3">
      <label className="grid gap-1 text-sm font-semibold">Nota para o lançamento de {reais(valorEdicao)} em {debitos[editar].data.split("-").reverse().join("/")}
        <select required disabled={gravando} value={notaEscolhida} onChange={evento => setNotaEscolhida(evento.target.value)} className="max-w-full rounded border bg-white p-2">
          <option value="">Selecione a nota</option>
          {notas.filter(nota => nota.centavos !== null).map(nota => <option key={nota.key} value={nota.key} disabled={saldoDisponivel(nota) < valorEdicao}>
            {nota.numero || nota.nome} · {nota.prestador || nota.nome} · {nota.competencia} · saldo {reais(saldoDisponivel(nota))}
          </option>)}
        </select>
      </label>
      <button disabled={!notaEscolhida || gravando} className="rounded bg-emerald-800 px-3 py-2 font-semibold text-white disabled:opacity-50">Salvar vínculo</button>
      {emEdicao && <button type="button" disabled={gravando} onClick={() => void gravarVinculo(null)} className="rounded border px-3 py-2">Desvincular</button>}
      <button type="button" disabled={gravando} onClick={() => setEditar(null)} className="rounded border px-3 py-2">Cancelar</button>
    </form>}
    {lido && debitos.length > 0 && <div className="overflow-x-auto"><h2 className="mb-2 font-bold">{todos ? "SAÍDAS DOS EXTRATOS" : "SAÍDAS DO EXTRATO"}</h2><table className="w-full text-sm"><thead className={cabecalho}><tr><th className="p-2">Data</th><th className="p-2">Lançamento</th>{todos && <th className="p-2">Extrato de origem</th>}<th className="p-2">Valor</th><th className="p-2">Nota correspondente</th></tr></thead><tbody>
      {debitos.map((saida, indice) => {
        const manual = vinculoDoDebito(saida);
        const notaManual = manual ? notaPorChave.get(manual.nota) : undefined;
        const {situacao, candidatas, mesmoMes} = conciliacao.lancamentos[indice];
        const possivelDuplicidade = candidatas.some(nota => notasPossivelmenteDuplicadas.has(nota.key));
        const candidataUnica = !manual && situacao === "vinculada" && candidatas.length === 1
          && !possivelDuplicidade ? candidatas[0] : undefined;
        const rotulo = manual ? "Vínculo manual" : situacao === "vinculada" ? possivelDuplicidade ? "Possível nota duplicada. Confira antes de vincular" : "Sugestão: favorecido, valor e competência conferem"
          : situacao === "revisar" ? mesmoMes ? "Mais de uma correspondência possível" : "Competência diferente. Conferir"
          : situacao === "sem-identificacao" ? "Mesmo valor, favorecido sem correspondência"
          : "Nenhuma nota com esse valor";
        return <tr id={`debito-${indice}`} key={JSON.stringify([saida.documento.key, saida.lancamento])} className="border-b"><td className="whitespace-nowrap p-2">{saida.data.split("-").reverse().join("/")}</td><td className="p-2">{saida.descricao || "—"}</td>{todos && <td className="p-2"><a href={href(saida.documento.key, saida.pagina)} target="_blank" rel="noreferrer" className="text-emerald-900 underline">{saida.documento.nome}</a></td>}<td className="whitespace-nowrap p-2">{reais(saida.centavos)}</td><td className="p-2"><span className="block font-semibold">{rotulo}</span>{manual && !notaManual && <a className={link} href={href(manual.nota)} target="_blank" rel="noreferrer">Abrir nota fora do período selecionado</a>}{(manual ? notaManual ? [notaManual] : [] : candidatas).map(nota => <a key={nota.key} href={href(nota.key)} target="_blank" rel="noreferrer" className="block text-emerald-900 underline">{nota.numero || nota.nome} {nota.prestador} · {nota.competencia}</a>)}<div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
          {candidataUnica && <button type="button" disabled={gravando} onClick={() => void gravarVinculo(candidataUnica.key, indice, true)} className="min-h-11 rounded-md bg-emerald-800 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">Vincular sugestão</button>}
          <button type="button" disabled={gravando} onClick={() => {setEditar(indice); setNotaEscolhida(manual?.nota || (candidatas.length === 1 && saldoDisponivel(candidatas[0]) >= saida.centavos ? candidatas[0].key : "")); setMensagemVinculo(""); document.getElementById("vincular-lancamento")?.scrollIntoView({block:"nearest"});}} className="min-h-11 text-sm font-semibold text-emerald-800 underline">{manual ? "Editar vínculo" : candidataUnica ? "Escolher outra nota" : "Escolher nota"}</button></div>{retornoRapido?.indice === indice && <p role="status" className="mt-1 text-sm font-semibold">{retornoRapido.mensagem}</p>}</td></tr>;
      })}
    </tbody></table></div>}
    <div className="overflow-x-auto"><h2 className="mb-2 font-bold">NOTAS FISCAIS DO PERÍODO</h2>{notas.length ? <table className="w-full text-sm"><thead className={cabecalho}><tr><th className="p-2">Nota</th><th className="p-2">Prestador</th><th className="p-2">Valor registrado</th><th className="p-2">Conferência</th></tr></thead><tbody>{notas.map(nota => <tr className="border-b" key={nota.key}><td className="p-2"><a className="text-emerald-900 underline" href={href(nota.key)} target="_blank" rel="noreferrer">{nota.numero || nota.nome}</a></td><td className="p-2">{nota.prestador || "—"}</td><td className="p-2">{nota.centavos === null ? "Não informado" : reais(nota.centavos)}</td><td className="p-2">{!lido ? "Aguardando leitura" : valoresVinculados.has(nota.key) && nota.centavos !== null ? `Vinculado: ${reais(valoresVinculados.get(nota.key) ?? 0)} · Falta: ${reais(nota.centavos - (valoresVinculados.get(nota.key) ?? 0))}` : nota.centavos === null ? "Conferir valor da nota" : conciliacao.vinculadas.has(nota.key) ? "Correspondência sugerida" : conciliacao.paraRevisar.has(nota.key) ? "Revisar correspondência" : "Sem lançamento identificado"}</td></tr>)}</tbody></table> : <p className="text-sm">Nenhuma nota cadastrada neste período.</p>}</div>
  </section>;
}
