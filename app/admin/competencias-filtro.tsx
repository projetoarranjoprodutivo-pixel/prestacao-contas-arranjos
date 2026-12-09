"use client";

import { useState } from "react";

const MESES = ["JANEIRO","FEVEREIRO","MARÇO","ABRIL","MAIO","JUNHO","JULHO","AGOSTO","SETEMBRO","OUTUBRO","NOVEMBRO","DEZEMBRO"];

export default function CompetenciasFiltro({aba,iniciais,disponiveis,associacaoPendencias,colaboradorPendencias,associacaoDocumentos,situacaoPendencias}:{aba:string;associacaoDocumentos?:string;associacaoPendencias?:string;colaboradorPendencias?:string;situacaoPendencias?:string;iniciais:string[];disponiveis:string[]}){
  const anosIniciais = iniciais.map(item => item.slice(0, 4)).sort();
  const anoInicial = anosIniciais[0] || disponiveis[0]?.slice(0, 4) || String(new Date().getFullYear());
  const [anoDe, setAnoDe] = useState(anoInicial);
  const [anoAte, setAnoAte] = useState(anosIniciais.at(-1) || anoInicial);
  const [meses, setMeses] = useState(() => new Set(iniciais.map(item => Number(item.slice(5, 7)))));
  const [editado, setEditado] = useState(false);
  const anos = [...new Set([...anosIniciais, anoInicial, "2026", "2027", ...disponiveis.map(item => item.slice(0, 4))])]
    .filter(item => /^\d{4}$/.test(item)).sort();
  const selecionadas = editado
    ? Array.from({ length: Number(anoAte) - Number(anoDe) + 1 }, (_, i) => Number(anoDe) + i)
      .flatMap(ano => [...meses].sort((a, b) => a - b).map(mes => `${ano}-${String(mes).padStart(2, "0")}`))
    : iniciais;
  function alternarMes(mes: number) {
    setEditado(true);
    setMeses(atuais => {
      const proximos = new Set(atuais);
      if (proximos.has(mes)) proximos.delete(mes);
      else proximos.add(mes);
      return proximos;
    });
  }
  function alternarTodos() {
    setEditado(true);
    setMeses(atuais => atuais.size === 12 ? new Set() : new Set(MESES.map((_, indice) => indice + 1)));
  }
  function alterarInicio(novoAno: string) {
    setEditado(true);
    setAnoDe(novoAno);
    if (novoAno > anoAte) setAnoAte(novoAno);
  }
  const classeAno = "mt-1 block h-11 min-w-28 rounded-lg border bg-white px-3";
  return <form className="grid w-full gap-3 sm:w-auto">
    <input type="hidden" name="aba" value={aba}/>
    {associacaoDocumentos&&<input type="hidden" name="associacaoDocumentos" value={associacaoDocumentos}/>}
    {associacaoPendencias&&<input type="hidden" name="associacaoPendencias" value={associacaoPendencias}/>}
    {colaboradorPendencias&&<input type="hidden" name="colaboradorPendencias" value={colaboradorPendencias}/>}
    {situacaoPendencias&&<input type="hidden" name="situacaoPendencias" value={situacaoPendencias}/>}
    {selecionadas.map(item=><input key={item} type="hidden" name="competencias" value={item}/>)}
    <div className="flex flex-wrap items-end gap-3">
      <label className="text-sm font-bold">ANO DE
        <select value={anoDe} onChange={e => alterarInicio(e.target.value)} className={classeAno}>
          {anos.map(item => <option key={item} value={item}>{item}</option>)}
        </select>
      </label>
      <label className="text-sm font-bold">ANO ATÉ
        <select value={anoAte} onChange={e => { setEditado(true); setAnoAte(e.target.value); }} className={classeAno}>
          {anos.filter(item => item >= anoDe).map(item => <option key={item} value={item}>{item}</option>)}
        </select>
      </label>
      <button disabled={!selecionadas.length} className="h-11 rounded-lg bg-emerald-700 px-5 font-bold text-white disabled:cursor-not-allowed disabled:opacity-50">CONSULTAR</button>
    </div>
    <fieldset className="rounded-xl border bg-white p-3"><legend className="px-1 text-sm font-bold">MESES</legend><label className="mb-3 flex cursor-pointer items-center gap-2 rounded-lg border border-emerald-700 bg-emerald-100 px-3 py-2 text-xs font-black text-emerald-950"><input type="checkbox" checked={meses.size===12} onChange={alternarTodos} className="h-4 w-4 accent-emerald-700"/>SELECIONAR TODOS</label><div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">{MESES.map((nome,indice)=>{const mes=indice+1;return <label key={nome} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs font-bold ${meses.has(mes)?"border-emerald-700 bg-emerald-50 text-emerald-950":"border-slate-200 text-slate-600"}`}><input type="checkbox" checked={meses.has(mes)} onChange={()=>alternarMes(mes)} className="h-4 w-4 accent-emerald-700"/>{nome}</label>})}</div></fieldset>
  </form>;
}
