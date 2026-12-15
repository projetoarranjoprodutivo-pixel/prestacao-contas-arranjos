"use client";

import { useState, type FormEvent } from "react";
import { categoriasChecklist, type ResultadoChecklist } from "@/lib/prestacao-final-preflight";

type Manifesto = { nome: string; arquivos: ({ caminho: string; base64: string } | { caminho: string; url: string; fotos?: string })[] };

const situacoesChecklist = {
  localizado: "Localizado no armazenamento",
  indisponivel: "Não encontrado no armazenamento",
  nao_verificado: "Não verificado no armazenamento",
} as const;

function ChecklistPrestacao({ resultado }: { resultado: ResultadoChecklist }) {
  const indisponiveis = resultado.arquivos.filter(arquivo => arquivo.situacao === "indisponivel");
  const naoVerificados = resultado.arquivos.filter(arquivo => arquivo.situacao === "nao_verificado");
  const termo = resultado.arquivos.find(arquivo => arquivo.categoria === "termo");
  return <section aria-label="Conferência do pacote" className="space-y-3 rounded-xl border bg-slate-50 p-4 text-sm">
    <h3 className="font-bold">Conferência do pacote: {resultado.associacao}</h3>
    <p>{termo ? `${categoriasChecklist.termo}: ${situacoesChecklist[termo.situacao].toLowerCase()}`
      : "Termo e plano de trabalho: nenhum termo identificado para este período."}</p>
    <div className="overflow-x-auto">
      <table className="w-full text-left">
        <caption className="pb-2 text-left text-slate-600">Arquivos cadastrados por competência. Zero indica que o pacote não encontrou arquivo daquele tipo no cadastro; não confirma exigência documental.</caption>
        <thead><tr className="border-b">
          <th scope="col" className="p-2">Competência</th>
          {(["relatorio", "nota", "extrato", "imagem", "fisica"] as const).map(categoria =>
            <th scope="col" key={categoria} className="p-2">{categoriasChecklist[categoria]}</th>)}
        </tr></thead>
        <tbody>{resultado.meses.map(({ competencia, totais, relatoriosComExtracao }) =>
          <tr key={competencia} className="border-b last:border-b-0">
            <th scope="row" className="whitespace-nowrap p-2">{competencia.slice(5)}/{competencia.slice(0, 4)}</th>
            <td className="p-2">{totais.relatorio}</td>
            <td className="p-2">{totais.nota}</td>
            <td className="p-2">{totais.extrato}</td>
            <td className="p-2">{totais.imagem}{relatoriosComExtracao > 0 && <span className="block text-xs">Extração de fotos a tentar em {relatoriosComExtracao} PDF(s)</span>}</td>
            <td className="p-2">{totais.fisica}</td>
          </tr>)}</tbody>
      </table>
    </div>
    {indisponiveis.length > 0 && <div className="text-amber-900">
      <p className="font-semibold">Arquivos cadastrados não encontrados no armazenamento</p>
      <ul className="list-inside list-disc">{indisponiveis.map((arquivo, i) =>
        <li key={i} className="break-words">{arquivo.caminho}{arquivo.inicio && ` (${arquivo.inicio}${arquivo.fim !== arquivo.inicio ? ` a ${arquivo.fim}` : ""})`}</li>)}</ul>
    </div>}
    {naoVerificados.length > 0 && <details>
      <summary className="cursor-pointer font-semibold">Arquivos com disponibilidade não verificada ({naoVerificados.length})</summary>
      <ul className="mt-2 list-inside list-disc">{naoVerificados.map((arquivo, i) =>
        <li key={i} className="break-words">{arquivo.caminho}</li>)}</ul>
    </details>}
    <p className="text-slate-600">A conferência não abre nem valida o conteúdo ou as assinaturas. O download pode continuar com os arquivos disponíveis.</p>
  </section>;
}

const campo = "mt-1 w-full rounded-lg border bg-white px-3 py-2 font-normal";
const complementos = [
  ["termo", "Número do termo", 40], ["processo", "Processo E-Docs", 60],
  ["chamamento", "Número do chamamento", 60], ["oficio", "Número do ofício", 40],
  ["vigencia", "Vigência do termo", 120], ["representante", "Representante indicado no termo", 160],
  ["conta", "Banco, agência e conta", 150], ["repasse", "Valor do repasse (R$)", 35],
] as const;

export default function OficiosAnexosForm({ associacoes, competencias }: {
  associacoes: string[]; competencias: string[];
}) {
  const [gerando, setGerando] = useState(false);
  const [progresso, setProgresso] = useState("");
  const [mensagem, setMensagem] = useState("");
  const [associacao, setAssociacao] = useState("");
  const [conferencia, setConferencia] = useState<{ solicitado: string; resultado: ResultadoChecklist } | null>(null);

  async function gerar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (gerando) return;
    const dados = Object.fromEntries(new FormData(evento.currentTarget));
    const solicitado = JSON.stringify(dados);
    const conferir = conferencia?.solicitado !== solicitado;
    setGerando(true);
    setProgresso("");
    setMensagem("");
    try {
      const resposta = await fetch("/api/admin/prestacao-associacao/oficios", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...dados, conferir }),
      });
      if (!resposta.ok) {
        const erro = await resposta.json().catch(() => null);
        throw new Error(erro && typeof erro === "object" && "message" in erro && typeof erro.message === "string"
          ? erro.message : conferir ? "Não foi possível conferir o pacote." : "Não foi possível gerar os arquivos.");
      }
      if (conferir) {
        setConferencia({ solicitado, resultado: await resposta.json() as ResultadoChecklist });
        return;
      }
      const manifesto: Manifesto = await resposta.json();
      const { gerarZipPrestacao } = await import("@/lib/zip-prestacao");
      const entradas = manifesto.arquivos.map(item => "base64" in item
        ? { caminho: item.caminho, bytes: Uint8Array.from(atob(item.base64), letra => letra.charCodeAt(0)) }
        : { caminho: item.caminho, key: item.url, fotos: item.fotos });
      const totalAnexos = entradas.filter(item => "key" in item).length;
      let lidos = 0;
      const fotos = entradas.some(item => "fotos" in item && item.fotos)
        ? (await import("@/lib/fotos-prestacao-browser")).extrairFotosPrestacao : undefined;
      const fluxo = gerarZipPrestacao(entradas, async caminho => {
        setProgresso(`Baixando comprovante ${++lidos} de ${totalAnexos}…`);
        const arquivo = await fetch(caminho, { cache: "no-store" });
        if (arquivo.status === 404) return null;
        if (!arquivo.ok || arquivo.redirected) throw new Error("Não foi possível baixar todos os comprovantes. Gere o pacote novamente.");
        return arquivo.arrayBuffer();
      }, fotos);
      const zip = await new Response(fluxo, { headers: { "Content-Type": "application/zip" } }).blob();
      const rodape = new DataView(await zip.slice(-22).arrayBuffer());
      if (rodape.byteLength !== 22 || rodape.getUint32(0, true) !== 0x06054b50 ||
          rodape.getUint32(12, true) + rodape.getUint32(16, true) !== zip.size - 22) {
        throw new Error("O ZIP chegou incompleto. Gere o pacote novamente.");
      }
      const url = URL.createObjectURL(zip);
      const link = document.createElement("a");
      link.href = url;
      link.download = manifesto.nome;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (erro) {
      setMensagem(erro instanceof Error ? erro.message : "Não foi possível gerar os arquivos.");
    } finally {
      setGerando(false);
    }
  }

  return <section id="oficios-anexos" className="mt-6 scroll-mt-5 rounded-2xl border border-emerald-200 bg-white p-5">
    <p className="text-sm text-slate-600">Baixe o ZIP com os cinco documentos em Word e os comprovantes disponíveis da associação no período.</p>
    <form className="mt-4 space-y-4" onSubmit={gerar} onChange={() => { setConferencia(null); setMensagem(""); }}>
      <fieldset disabled={gerando} className="grid gap-3 sm:grid-cols-3">
        <label className="text-sm font-bold">Associação
          <select required name="associacao" className={campo} value={associacao} onChange={e => setAssociacao(e.currentTarget.value)}>
            <option value="">Selecione</option>
            {associacoes.map(nome => <option key={nome}>{nome}</option>)}
          </select>
        </label>
        <label className="text-sm font-bold">Competência inicial
          <input required type="month" name="inicio" className={campo} defaultValue={competencias[0]} />
        </label>
        <label className="text-sm font-bold">Competência final
          <input required type="month" name="fim" className={campo} defaultValue={competencias.at(-1)} />
        </label>
      </fieldset>
      <details key={associacao} className="rounded-lg border p-3">
        <summary className="cursor-pointer text-sm font-bold">Complementar dados do termo e do ofício</summary>
        <p className="mt-2 text-sm text-slate-600">Preencha os campos que faltam. O sistema usa o cadastro da associação e o termo de fomento quando ele está identificado para o período.</p>
        <fieldset disabled={gerando} className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="text-sm font-bold">Tipo de termo
            <select name="tipo" className={campo} defaultValue=""><option value="">Automático</option><option>Colaboração</option><option>Fomento</option></select>
          </label>
          {complementos.map(([nome, rotulo, tamanho]) => <label key={nome} className="text-sm font-bold">{rotulo}
            <input name={nome} className={campo} maxLength={tamanho} inputMode={nome === "repasse" ? "decimal" : undefined} />
          </label>)}
          <label className="text-sm font-bold">Data do repasse
            <input type="date" name="dataRepasse" className={campo} />
          </label>
          <label className="text-sm font-bold sm:col-span-2">Objeto do termo
            <textarea name="objeto" className={campo} rows={2} maxLength={600} />
          </label>
        </fieldset>
      </details>
      <div aria-live="polite">{conferencia && <ChecklistPrestacao resultado={conferencia.resultado} />}</div>
      <button type="submit" disabled={gerando || !associacao} className="rounded-lg bg-emerald-800 px-4 py-2 text-sm font-bold text-white disabled:opacity-60">
        {gerando ? progresso || (conferencia ? "Preparando documentos…" : "Conferindo arquivos…")
          : conferencia ? "Baixar ZIP da prestação final" : "Conferir arquivos do pacote"}
      </button>
      {mensagem && <p role="alert" className="text-sm text-red-800">{mensagem}</p>}
    </form>
  </section>;
}
