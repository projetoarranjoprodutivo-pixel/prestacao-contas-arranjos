"use client";

import { useState, type FormEvent } from "react";

type Manifesto = { nome: string; arquivos: ({ caminho: string; base64: string } | { caminho: string; url: string; fotos?: string })[] };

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

  async function gerar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (gerando) return;
    setGerando(true);
    setProgresso("");
    setMensagem("");
    try {
      const dados = Object.fromEntries(new FormData(evento.currentTarget));
      const resposta = await fetch("/api/admin/prestacao-associacao/oficios", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(dados),
      });
      if (!resposta.ok) {
        const erro = await resposta.json().catch(() => null);
        throw new Error(erro && typeof erro === "object" && "message" in erro && typeof erro.message === "string"
          ? erro.message : "Não foi possível gerar os arquivos.");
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
    <form className="mt-4 space-y-4" onSubmit={gerar}>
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
      <button type="submit" disabled={gerando || !associacao} className="rounded-lg bg-emerald-800 px-4 py-2 text-sm font-bold text-white disabled:opacity-60">
        {gerando ? progresso || "Preparando documentos…" : "Baixar ZIP da prestação final"}
      </button>
      {mensagem && <p role="alert" className="text-sm text-red-800">{mensagem}</p>}
    </form>
  </section>;
}
