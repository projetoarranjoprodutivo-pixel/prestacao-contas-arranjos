"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { Agricultor, GrupoAgricultores } from "@/db/agricultores";
import { chaveMunicipio } from "@/lib/associacoes-municipios";

const campo = "min-w-0 rounded-lg border bg-white px-3 py-2";
const botao = "rounded-lg bg-emerald-800 px-4 py-2 text-sm font-bold text-white disabled:opacity-60";

function municipiosDoFiltro(grupos: GrupoAgricultores[], associacao: string) {
  if (associacao) return grupos.find(g => g.associacao === associacao)?.municipios ?? [];
  const municipios = new Map<string, string>();
  for (const grupo of grupos) {
    for (const municipio of grupo.municipios) municipios.set(chaveMunicipio(municipio), municipio);
  }
  return [...municipios.values()].sort((a, b) => a.localeCompare(b, "pt-BR"));
}

export function FiltrosAgricultores({ grupos, associacao, municipio }: {
  grupos: GrupoAgricultores[]; associacao: string; municipio: string;
}) {
  const [grupo, setGrupo] = useState(associacao);
  const [local, setLocal] = useState(municipio);
  return <form className="flex flex-wrap items-end gap-3 rounded-xl border bg-white p-4" action="/admin/agricultores">
    <label className="grid gap-1 text-sm font-bold">Associação
      <select name="associacao" className={campo} value={grupo} onChange={e => { setGrupo(e.target.value); setLocal(""); }}>
        <option value="">Todas as associações</option>
        {grupos.map(g => <option key={g.associacao}>{g.associacao}</option>)}
      </select>
    </label>
    <label className="grid gap-1 text-sm font-bold">Município
      <select name="municipio" className={campo} value={local} onChange={e => setLocal(e.target.value)}>
        <option value="">Todos os municípios</option>
        {municipiosDoFiltro(grupos, grupo).map(m => <option value={chaveMunicipio(m)} key={chaveMunicipio(m)}>{m}</option>)}
      </select>
    </label>
    <button className={botao}>Consultar</button>
    {(associacao || municipio) && <a className="px-2 py-2 text-sm font-bold text-emerald-800 underline" href="/admin/agricultores">Limpar filtros</a>}
  </form>;
}

export function CadastroAgricultores({ grupos, registros, associacaoInicial, municipioInicial }: {
  grupos: GrupoAgricultores[]; registros: Agricultor[]; associacaoInicial: string; municipioInicial: string;
}) {
  const router = useRouter();
  const [formulario, setFormulario] = useState<(Agricultor & { editar: boolean }) | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [excluindo, setExcluindo] = useState<string | null>(null);
  const [erroExclusao, setErroExclusao] = useState<{ id: string; mensagem: string } | null>(null);
  const [mensagem, setMensagem] = useState("");
  const [erro, setErro] = useState("");
  const ocupado = salvando || excluindo !== null;

  function abrir(agricultor: Agricultor, editar = true) {
    setErro("");
    setMensagem("");
    const municipios = municipiosDoFiltro(grupos, agricultor.associacao);
    setFormulario({ ...agricultor, editar, municipio: municipios.find(m => chaveMunicipio(m) === chaveMunicipio(agricultor.municipio)) ?? "" });
  }

  async function salvar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!formulario || ocupado) return;
    setSalvando(true);
    setErro("");
    try {
      const resposta = await fetch("/api/admin/agricultores", {
        method: formulario.editar ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(formulario),
      });
      if (!resposta.ok) {
        const dados = await resposta.json().catch(() => null);
        const detalhe = dados && typeof dados === "object" && "message" in dados ? dados.message : null;
        setErro(typeof detalhe === "string" ? detalhe : "Não foi possível salvar o cadastro.");
        return;
      }
      setMensagem(formulario.editar ? "Cadastro atualizado." : "Agricultor cadastrado.");
      setFormulario(null);
      router.refresh();
    } catch {
      setErro("Não foi possível salvar o cadastro. Tente novamente.");
    } finally {
      setSalvando(false);
    }
  }

  async function excluir({ id, revisao, nome, associacao, municipio }: Agricultor) {
    if (ocupado || !window.confirm(`Excluir o cadastro de ${nome} (${associacao} · ${municipio})?`)) return;
    setExcluindo(id);
    setErroExclusao(null);
    setMensagem("");
    try {
      const resposta = await fetch("/api/admin/agricultores", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, revisao }),
      });
      if (!resposta.ok) {
        const dados = await resposta.json().catch(() => null);
        const detalhe = dados && typeof dados === "object" && "message" in dados ? dados.message : null;
        setErroExclusao({ id, mensagem: typeof detalhe === "string" ? detalhe : "Não foi possível excluir o cadastro." });
        return;
      }
      setFormulario(atual => atual?.id === id ? null : atual);
      setMensagem(`Cadastro de ${nome} excluído.`);
      router.refresh();
    } catch {
      setErroExclusao({ id, mensagem: "Não foi possível excluir o cadastro. Tente novamente." });
    } finally {
      setExcluindo(null);
    }
  }

  return <section className="space-y-4 rounded-xl border bg-white p-4">
    <ImportarCelulares />
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-lg font-bold">Agricultores cadastrados</h2>
      <button type="button" disabled={ocupado} className={botao} onClick={() => abrir({
        id: crypto.randomUUID(), revisao: 0, nome: "", celular: "", associacao: associacaoInicial, municipio: municipioInicial,
      }, false)}>Incluir agricultor</button>
    </div>
    {mensagem && <p role="status" className="text-sm font-bold text-emerald-800">{mensagem}</p>}
    {formulario && <form id="editar-agricultor" onSubmit={salvar} className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
      <h3 className="font-bold">{formulario.editar ? "Editar agricultor" : "Novo agricultor"}</h3>
      <fieldset disabled={salvando} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="grid gap-1 text-sm font-bold">Nome do agricultor
          <input autoFocus className={campo} required maxLength={200} value={formulario.nome} onChange={e => setFormulario({ ...formulario, nome: e.target.value })} />
        </label>
        <label className="grid gap-1 text-sm font-bold">Celular
          <input type="tel" autoComplete="tel" className={campo} maxLength={30} placeholder="(27) 99999-9999"
            value={formulario.celular} onChange={e => setFormulario({ ...formulario, celular: e.target.value })} />
        </label>
        <label className="grid gap-1 text-sm font-bold">Associação
          <select className={campo} required value={formulario.associacao} onChange={e => setFormulario({ ...formulario, associacao: e.target.value, municipio: "" })}>
            <option value="">Selecione</option>
            {grupos.map(g => <option key={g.associacao}>{g.associacao}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm font-bold">Município
          <select className={campo} required disabled={!formulario.associacao} value={formulario.municipio} onChange={e => setFormulario({ ...formulario, municipio: e.target.value })}>
            <option value="">Selecione</option>
            {municipiosDoFiltro(grupos, formulario.associacao).map(m => <option key={m}>{m}</option>)}
          </select>
        </label>
      </fieldset>
      {erro && <p role="alert" className="text-sm font-bold text-red-800">{erro}</p>}
      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={ocupado || !formulario.municipio} className={botao}>{salvando ? "Salvando…" : "Salvar cadastro"}</button>
        <button type="button" disabled={salvando} className="px-3 py-2 text-sm font-bold" onClick={() => setFormulario(null)}>Cancelar</button>
      </div>
    </form>}
    {registros.length === 0 ? <p className="text-sm text-slate-600">Nenhum agricultor encontrado para os filtros selecionados.</p>
      : <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-100">
            <tr><th className="p-3" scope="col">Nome</th><th className="p-3" scope="col">Associação</th><th className="p-3" scope="col">Município</th><th className="p-3" scope="col">Celular</th><th className="p-3" scope="col">Ações</th></tr>
          </thead>
          <tbody>
            {registros.map(agricultor => <tr key={agricultor.id} className="border-b">
              <td className="p-3 font-bold">{agricultor.nome}</td>
              <td className="p-3">{agricultor.associacao}</td>
              <td className="p-3">{agricultor.municipio}</td>
              <td className="whitespace-nowrap p-3">{agricultor.celular || "—"}</td>
              <td className="p-3">
                <div className="flex gap-3">
                  <button type="button" disabled={ocupado} className="font-bold text-emerald-800 underline disabled:opacity-60" aria-label={`Editar ${agricultor.nome}`} onClick={() => abrir(agricultor)}>Editar</button>
                  <button type="button" disabled={ocupado} className="font-bold text-red-800 underline disabled:opacity-60" aria-label={`Excluir ${agricultor.nome}`} onClick={() => excluir(agricultor)}>{excluindo === agricultor.id ? "Excluindo…" : "Excluir"}</button>
                </div>
                {erroExclusao?.id === agricultor.id && <p role="alert" className="mt-1 text-xs text-red-800">{erroExclusao.mensagem}</p>}
              </td>
            </tr>)}
          </tbody>
        </table>
      </div>}
  </section>;
}

function ImportarCelulares() {
  const [texto,setTexto] = useState("");
  const [ocupado,setOcupado] = useState(false);
  const [mensagem,setMensagem] = useState("");
  const router = useRouter();
  async function importar() {
    setOcupado(true);
    let salvos = 0, existentes = 0, pendentes = 0;
    try {
      const linhas = texto.trim().split(/\r?\n/);
      const contatos = new Map<string,{nome:string;associacao:string;municipio:string;celular:string}>();
      for (const [i,linha] of linhas.entries()) {
        const partes = linha.split("\t").map(v => v.trim());
        const [nome,associacao,municipio,telefone] = partes;
        if (i === 0 && associacao?.toLowerCase() === "associação" && municipio?.toLowerCase() === "município") continue;
        const numero = (telefone || "").replace(/[() -]/g,"");
        if (partes.length !== 4 || !nome || !municipio || !associacao || !/^\d{2}9\d{8}$/.test(numero)) throw Error("Confira as quatro colunas e o celular na linha "+(i+1)+".");
        const celular = numero.replace(/^(\d{2})(\d{5})(\d{4})$/,"($1) $2-$3");
        const chave = JSON.stringify([nome,associacao,municipio].map(chaveMunicipio));
        if (contatos.has(chave) && contatos.get(chave)?.celular !== celular) throw Error("Números divergentes na linha "+(i+1)+".");
        contatos.set(chave,{nome,associacao,municipio,celular});
      }
      const itens = [...contatos.values()];
      if (!itens.length) throw Error("Inclua pelo menos um contato.");
      for (let i=0;i<itens.length;i+=40) {
        setMensagem("Conferindo contatos: "+i+" de "+itens.length);
        const resposta = await fetch("/api/admin/agricultores",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify(itens.slice(i,i+40))});
        if (!resposta.ok) throw Error("O portal interrompeu o lote. Você pode reenviar os mesmos contatos.");
        const r = await resposta.json();
        salvos += r.salvos; existentes += r.existentes; pendentes += r.pendentes;
      }
      setMensagem("Concluído. Preenchidos: "+salvos+". Já preenchidos: "+existentes+". Pendentes: "+pendentes+".");
      router.refresh();
    } catch (erro) { setMensagem((erro instanceof Error ? erro.message : "Falha na importação.")+" Preenchimentos confirmados nesta tentativa: "+salvos+"."); }
    finally { setOcupado(false); }
  }
  return <details className="rounded-lg border p-3"><summary className="cursor-pointer font-bold">Importar celulares do Excel</summary>
    <label className="mt-3 block">Cole as quatro colunas do Excel na ordem: nome, associação, município e celular.
      <textarea className="my-2 block w-full rounded border p-2" rows={4} value={texto} disabled={ocupado} onChange={e=>setTexto(e.target.value)} /></label>
    <label className="mb-3 block">Ou selecione um arquivo separado por tabulações (.tsv)<input className="block" type="file" accept=".tsv,.txt" disabled={ocupado} onChange={async e=>{const arquivo=e.target.files?.[0]; if(arquivo) setTexto(await arquivo.text());}} /></label>
    <button type="button" className="rounded bg-emerald-800 px-4 py-2 font-bold text-white" disabled={ocupado || !texto.trim()} onClick={importar}>Preencher celulares em branco</button>
    <p role="status">{mensagem}</p></details>;
}
