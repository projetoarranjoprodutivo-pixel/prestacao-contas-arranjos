"use client";

import { useEffect, useRef, useState } from "react";
import { EnviarPendencias } from "./enviar-pendencias";
import type { CandidatoGmail } from "@/lib/gmail-revisao-candidatos";

type Destinatario = {nome: string; destinatario: string; colaboradorId?: number};
type Props = {
  contas: string[]; destinatarios: Destinatario[]; comprovante: string; semEmail: number;
  consultas: {consulta: string; competencia: string}[]; associacao?: string; competencias: string[];
  idsSemConsulta: number[]; configurado: boolean;
};
const caixa = "arranjosprodutivos2026@gmail.com";
const mensagens: Record<string, string> = {
  autorizar: "Autorize a conta principal para a consulta de anexos ou reconecte a leitura no Google.",
  expirado: "Este filtro expirou. Recarregue a aba e consulte novamente.",
  restrito: "A consulta está disponível apenas para a administração principal.",
  indisponivel: "A configuração do Gmail não está disponível no portal.",
  falha: "Não foi possível concluir a consulta. Nenhum documento foi marcado como faltante ou validado.",
};

export function RevisaoGmailPendencias({consultas, associacao, competencias, idsSemConsulta,
  configurado, ...envio}: Props) {
  const [buscando, setBuscando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [versaoRevisao, setVersaoRevisao] = useState(0);
  const [resultado, setResultado] = useState<{candidatos: CandidatoGmail[]; parcial: boolean} | null>(null);
  const [estado, setEstado] = useState("");
  const [revisados, setRevisados] = useState<number[]>([]);
  const [conferenciaManual, setConferenciaManual] = useState(false);
  const requisicao = useRef<AbortController | null>(null);
  const [progresso, setProgresso] = useState({lote: 0, paginas: 0});
  const [falhas, setFalhas] = useState<string[]>([]);
  useEffect(() => () => requisicao.current?.abort(), []);
  const piloto = competencias.length > 0 && envio.destinatarios.length > 0;
  const achados = resultado?.candidatos ?? [];
  const grupos = new Map<string, CandidatoGmail[]>();
  for (const item of achados) {
    const grupo = item.competencia + " · " + item.associacao;
    const itens = grupos.get(grupo);
    if (itens) itens.push(item);
    else grupos.set(grupo, [item]);
  }
  const retidos = new Set([...achados.map(a => a.colaboradorId), ...idsSemConsulta]);
  const bloqueados = piloto ? envio.destinatarios.flatMap((item, i) =>
    item.colaboradorId !== undefined && retidos.has(item.colaboradorId) && !revisados.includes(item.colaboradorId) ? [i] : []) : [];

  async function buscar() {
    if (enviando || requisicao.current) return;
    const ctrl = new AbortController();
    requisicao.current = ctrl;
    setVersaoRevisao(v => v + 1);
    setBuscando(true);
    setEstado("");
    setResultado(null);
    setRevisados([]);
    setFalhas([]);
    setProgresso({lote: 0, paginas: 0});
    setConferenciaManual(false);
    const acumulados = new Map<string, CandidatoGmail>();
    const incompletos: string[] = [];
    let paginas = 0;
    let atual = 0;
    try {
      for (const lote of consultas) {
        if (ctrl.signal.aborted) break;
        atual++;
        const vistos = new Set<string>();
        let paginaToken: string | undefined;
        do {
          if (ctrl.signal.aborted) break;
          let dados;
          try {
            const resposta = await fetch("/api/admin/gmail/revisar", {method: "POST",
              headers: {"Content-Type": "application/json"}, signal: ctrl.signal,
              body: JSON.stringify({consulta: lote.consulta, paginaToken})});
            dados = await resposta.json().catch(() => null);
            if (!resposta.ok || dados?.estado !== "consultado" || !Array.isArray(dados.candidatos)) {
              const erro = dados?.estado && dados.estado in mensagens ? dados.estado : "falha";
              setEstado(erro);
              incompletos.push(lote.competencia + " · lote " + atual);
              if (["autorizar", "expirado", "restrito", "indisponivel"].includes(erro)) return;
              break;
            }
          } catch {
            if (!ctrl.signal.aborted) {
              setEstado("falha");
              incompletos.push(lote.competencia + " · lote " + atual);
            }
            break;
          }
          for (const item of dados.candidatos as CandidatoGmail[]) {
            const chave = JSON.stringify([item.colaboradorId, item.associacao, item.competencia,
              item.tipo, item.emailId, item.arquivo]);
            acumulados.set(chave, item);
          }
          setProgresso({lote: atual, paginas: ++paginas});
          paginaToken = dados.proximaPagina;
          if (dados.parcial || (paginaToken && vistos.has(paginaToken))) {
            incompletos.push(lote.competencia + " · lote " + atual);
            if (paginaToken && vistos.has(paginaToken)) break;
          }
          if (paginaToken) vistos.add(paginaToken);
          if (paginaToken || atual < consultas.length)
            await new Promise(resolve => setTimeout(resolve, 150));
        } while (paginaToken);
      }
    } finally {
      setFalhas([...new Set(incompletos)]);
      setResultado({candidatos: Array.from(acumulados.values()).sort((a, b) =>
        a.competencia.localeCompare(b.competencia) || a.associacao.localeCompare(b.associacao)),
        parcial: ctrl.signal.aborted || incompletos.length > 0 || atual < consultas.length});
      requisicao.current = null;
      setBuscando(false);
    }
  }

  function cancelar() {
    requisicao.current?.abort();
  }

  return <>
    <details className="rounded-xl border border-emerald-200 bg-white p-4">
      <summary className="cursor-pointer font-bold text-emerald-900">Conferir anexos do Gmail antes de cobrar</summary>
      <div className="mt-3 space-y-3 text-sm">
        <p>Consulta por lotes das associações e competências encerradas nos filtros ativos. Os anexos sugeridos ficam aguardando revisão. A consulta não importa arquivos, não dá baixa e não envia cobranças.</p>
        <p><strong>{associacao || "Todas as associações"} · {competencias.length ? competencias.join(", ") : "Nenhuma competência encerrada"}</strong></p>
        {!envio.destinatarios.length && <p>Nenhuma cobrança com e-mail cadastrado neste filtro.</p>}
        <a className="inline-block font-bold text-emerald-800 underline" href="/api/admin/gmail#consulta-anexos" target="_blank" rel="noreferrer">
          Gerenciar autorização de leitura
        </a>
        {!configurado && <p>O Gmail não está configurado neste ambiente.</p>}
        {piloto && consultas.length > 0 && <button type="button" disabled={buscando || enviando}
          className="block rounded-lg bg-emerald-800 px-4 py-2 font-bold text-white disabled:opacity-50"
          onClick={buscar}>{buscando ? "Consultando…" : "Consultar anexos"}</button>}
        {buscando && <button type="button" onClick={cancelar} className="underline">Interromper consulta</button>}
        {(buscando || progresso.paginas > 0) && <p role="status">Lote {progresso.lote} de {consultas.length} · {progresso.paginas} página(s) lida(s)</p>}
        {estado && <p role="status" className="font-semibold text-amber-900">{mensagens[estado]}</p>}
        {piloto && (!!estado || !configurado || resultado?.parcial || consultas.length === 0) && <label className="flex items-start gap-2 font-semibold">
          <input type="checkbox" disabled={enviando || buscando} checked={conferenciaManual} onChange={e => { setConferenciaManual(e.target.checked); setVersaoRevisao(v => v + 1); }}/>
          Já conferi manualmente no Gmail os documentos deste filtro e posso revisar a lista de cobranças.
        </label>}
        {(resultado || (piloto && consultas.length === 0)) && <div className="space-y-3" aria-live="polite">
          {resultado && <p className="font-semibold">{achados.length ? achados.length + " anexo(s) para conferência." : "Nenhum anexo identificado nesta consulta."} Não encontrar um anexo não comprova que o documento não foi recebido.</p>}
          {resultado?.parcial && <p className="font-semibold text-amber-900">Consulta incompleta. Não use a lista como confirmação de ausência. {falhas.length ? "Lotes incompletos: " + falhas.join(", ") : "A consulta não cobriu todo o recorte."}</p>}
          {Array.from(grupos, ([titulo, itens]) => <details key={titulo} className="rounded-lg border p-2"><summary className="cursor-pointer font-bold">{titulo} · {itens.length} sugestão(ões)</summary><div className="mt-2 space-y-2">{itens.map((item, i) => <div className="rounded-lg border border-amber-200 bg-amber-50 p-3"
            key={item.colaboradorId + "-" + item.emailId + "-" + i}>
            <p className="font-bold">{item.associacao} · {item.competencia} · {item.nome} · {item.tipo === "nota" ? "Nota fiscal" : "Relatório"}</p>
            <p className="break-words">{item.arquivo}</p>
            <p>{item.observacao}</p>
            <a target="_blank" rel="noopener noreferrer" className="font-bold text-emerald-800 underline"
              href={"https://mail.google.com/mail/u/?authuser=" + encodeURIComponent(caixa) + "#all/" + item.emailId}>
              Abrir no Gmail · {new Date(item.recebidoEm).toLocaleDateString("pt-BR", {timeZone: "America/Sao_Paulo"})}
            </a>
          </div>)}</div></details>)}
          {!!retidos.size && <div className="space-y-2">
            <p>{idsSemConsulta.length > 0 && "E-mails compartilhados ou fora do padrão aceito também exigem conferência manual. "}Os nomes abaixo não entram no envio até você confirmar a decisão:</p>
            {envio.destinatarios.filter(d => d.colaboradorId !== undefined && retidos.has(d.colaboradorId)).map(d => {
              const id = d.colaboradorId!;
              return <label key={id} className="flex items-start gap-2">
                <input type="checkbox" disabled={enviando || buscando} checked={revisados.includes(id)} onChange={e => {
                  setRevisados(v => e.target.checked ? [...v, id] : v.filter(item => item !== id));
                  setVersaoRevisao(v => v + 1);
                }}/>
                Conferi a documentação e decidi manter a cobrança de {d.nome}.
              </label>;
            })}
          </div>}
        </div>}
      </div>
    </details>
    <EnviarPendencias {...envio} bloqueados={bloqueados} aoEnviar={setEnviando} versaoRevisao={versaoRevisao}
      exigeConsulta={buscando || (piloto && !conferenciaManual && (!resultado || resultado.parcial))}/>
  </>;
}
