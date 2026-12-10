"use client";
import {useCallback, useEffect, useState} from "react";
import { lerSaidas } from "@/lib/conferencia-extratos";

export type ExtratoDoTermo = { key: string; nome: string; inicio: string; fim: string };
const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const meses = new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "UTC" });

function periodoDosExtratos(inicio: string, fim: string) {
 const mes = (valor: string) => meses.format(new Date(valor + "-01T00:00:00Z"));
 const anoInicial = inicio.slice(0, 4);
 const anoFinal = fim.slice(0, 4);
 if (inicio === fim) return `${mes(inicio)} de ${anoInicial}`;
 if (anoInicial === anoFinal) return `${mes(inicio)} a ${mes(fim)} de ${anoFinal}`;
 return `${mes(inicio)} de ${anoInicial} a ${mes(fim)} de ${anoFinal}`;
}

const semExtratos: ExtratoDoTermo[] = [];
let filaDeLeitura: Promise<void> = Promise.resolve();

export default function TermoFomento({id,nome,documentos,extratos=semExtratos}:{id:number;nome:string;extratos?:ExtratoDoTermo[];documentos:Array<{key:string;nome:string;categoria?:string;valorGlobal?:number}>}){
 const [msg,setMsg]=useState("");const [salvando,setSalvando]=useState(false);
 const [total, setTotal] = useState<number | null>(null);
 const [lendo, setLendo] = useState(extratos.length > 0);
 const [periodo, setPeriodo] = useState("");
 const termos=documentos.filter(d=>d.categoria==="termo-fomento");

 const calcularSaidas = useCallback(async (signal?: AbortSignal) => {
  if (signal?.aborted) return;
  setLendo(true);
  setTotal(null);
  setPeriodo("");
  const ocorrencias = new Map<string, number>();
  let centavos = 0;
  let lidos = 0;
  let inicio = "";
  let fim = "";
  try {
   const { lerTextoRelatorioPdf } = await import("@/lib/leitura-pdf-browser");
   for (const extrato of extratos) {
    if (signal?.aborted) return;
    const controller = new AbortController();
    const cancelar = () => controller.abort();
    signal?.addEventListener("abort", cancelar, { once: true });
    const timeout = window.setTimeout(cancelar, 60_000);
    try {
     const resposta = await fetch("/api/admin/documentos-associacao/arquivo?key=" + encodeURIComponent(extrato.key), { signal: controller.signal });
     if (!resposta.ok) throw new Error("arquivo indisponível");
     const pdf = await resposta.blob();
     if (pdf.type !== "application/pdf") throw new Error("arquivo fora do formato PDF");
     const texto = await lerTextoRelatorioPdf(new File([pdf], extrato.nome), controller.signal, () => {});
     if (!texto.replace(/\[PÁGINA \d+\]/g, "").trim()) throw new Error("PDF sem texto pesquisável");
     const leitura = lerSaidas(texto, extrato.inicio, extrato.fim);
     lidos++;
     if (/^20\d{2}-(0[1-9]|1[0-2])$/.test(extrato.inicio) && (!inicio || extrato.inicio < inicio)) inicio = extrato.inicio;
     if (/^20\d{2}-(0[1-9]|1[0-2])$/.test(extrato.fim) && (!fim || extrato.fim > fim)) fim = extrato.fim;
     const nesteExtrato = new Map<string, number>();
     for (const saida of leitura.saidas) {
      const chave = JSON.stringify([saida.data, saida.descricao.toUpperCase().replace(/\s+/g, " ").trim(), saida.centavos]);
      const vezes = (nesteExtrato.get(chave) ?? 0) + 1;
      nesteExtrato.set(chave, vezes);
      // Conserva repetições no mesmo extrato e evita somar novamente em PDFs que se sobrepõem.
      if (vezes <= (ocorrencias.get(chave) ?? 0)) continue;
      ocorrencias.set(chave, vezes);
      centavos += saida.centavos;
     }
    } catch {
     // A conferência de extratos apresenta o diagnóstico por arquivo.
    } finally {
     window.clearTimeout(timeout);
     signal?.removeEventListener("abort", cancelar);
    }
   }
   if (signal?.aborted) return;
   if (lidos) setTotal(centavos);
   if (inicio && fim) setPeriodo(periodoDosExtratos(inicio, fim));
  } catch {
   // Mantém o total indisponível quando o leitor não inicia.
  } finally {
   if (!signal?.aborted) setLendo(false);
  }
 }, [extratos]);

 useEffect(() => {
  if (!extratos.length) return;
  const controller = new AbortController();
  filaDeLeitura = filaDeLeitura.then(() => calcularSaidas(controller.signal));
  return () => controller.abort();
 }, [calcularSaidas, extratos]);

 const saidas = <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs">
  <p className="font-semibold text-emerald-900">Saídas em extrato</p>
  {periodo && <p className="mt-1 text-slate-700">{periodo}</p>}
  <p className="mt-1 font-bold" aria-live="polite">{total !== null ? moeda.format(total / 100) : lendo ? "Calculando…" : extratos.length ? "—" : "Sem extrato cadastrado"}</p>
 </div>;
 return <div className="mt-3 border-t pt-3"><p className="text-xs font-bold text-emerald-900">TERMO DE FOMENTO</p>{termos.map(d=><div key={d.key} className="mb-3"><a href={`/api/admin/associacoes/termo-fomento?id=${id}&key=${encodeURIComponent(d.key)}`} target="_blank" rel="noopener noreferrer" className="mt-2 block rounded-lg border border-emerald-700 bg-white px-3 py-2 text-sm font-bold text-emerald-900">Consultar termo de fomento<span className="block break-words text-xs font-normal">{d.nome}</span></a><div className="mt-2 flex flex-wrap items-end gap-3"><ValorTermo id={id} documento={d}/>{saidas}</div></div>)}{!termos.length&&<p className="mt-1 text-xs text-slate-500">Nenhum termo cadastrado.</p>}{!termos.length&&<div className="mt-2">{saidas}</div>}<label className="mt-2 block text-xs font-semibold">{salvando?"Enviando…":"Incluir termo de fomento (PDF)"}<input aria-label={`Termo de fomento ${nome}`} type="file" accept="application/pdf,.pdf" disabled={salvando} className="mt-1 block w-full text-xs" onChange={async e=>{const arquivo=e.target.files?.[0];if(!arquivo)return;setSalvando(true);setMsg("");try{const form=new FormData();form.set("id",String(id));form.set("arquivo",arquivo);const r=await fetch("/api/admin/associacoes/termo-fomento",{method:"POST",body:form});const d=await r.json() as {message:string};if(!r.ok)throw new Error(d.message);setMsg(d.message);location.reload();}catch(err){setMsg(err instanceof Error?err.message:"Erro ao enviar.");}finally{setSalvando(false);}}}/></label>{msg&&<p role="status" className="mt-2 text-xs">{msg}</p>}</div>;
}

function ValorTermo({id,documento}:{id:number;documento:{key:string;valorGlobal?:number}}){
 const [valor,setValor]=useState(documento.valorGlobal?.toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2})??"");
 const [mensagem,setMensagem]=useState("");
 const [salvando,setSalvando]=useState(false);

 async function salvar(){
  setSalvando(true);
  setMensagem("");
  try{
   const resposta=await fetch("/api/admin/associacoes/termo-fomento",{
    method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({id,key:documento.key,valor}),
   });
   const dados=await resposta.json() as {message:string};
   setMensagem(dados.message);
  }catch{
   setMensagem("Não foi possível salvar o valor do termo.");
  }finally{
   setSalvando(false);
  }
 }

 return <div className="mt-2">
  <div className="flex flex-wrap items-end gap-2">
   <label className="text-xs font-semibold">Valor do termo (R$)
    <input inputMode="decimal" value={valor} onChange={e=>{setValor(e.target.value);setMensagem("");}}
     placeholder="0,00" className="mt-1 block rounded-lg border border-slate-300 px-3 py-2 text-sm"/>
   </label>
   <button type="button" disabled={salvando||!valor.trim()} onClick={salvar}
    className="rounded-lg bg-emerald-800 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{salvando?"Salvando…":"Salvar valor"}</button>
  </div>
  {mensagem&&<p role="status" className="mt-1 text-xs">{mensagem}</p>}
 </div>;
}
