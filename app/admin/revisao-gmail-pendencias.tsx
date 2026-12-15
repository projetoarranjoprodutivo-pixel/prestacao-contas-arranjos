"use client";

import { useState } from "react";
import { EnviarPendencias } from "./enviar-pendencias";
import type { CandidatoGmail } from "@/lib/gmail-revisao-candidatos";

type Destinatario = {nome: string; destinatario: string; colaboradorId?: number};
type Props = {
  contas: string[]; destinatarios: Destinatario[]; comprovante: string; semEmail: number;
  consulta: string; associacao?: string; competencia?: string;
  idsSemConsulta: number[]; limiteExcedido: boolean; configurado: boolean;
};
const caixa = "arranjosprodutivos2026@gmail.com";
const mensagens: Record<string, string> = {
  autorizar: "Autorize a conta principal para a consulta de anexos ou reconecte a leitura no Google.",
  expirado: "Este filtro expirou. Recarregue a aba e consulte novamente.",
  restrito: "A consulta está disponível apenas para a conta responsável pelo piloto.",
  indisponivel: "A configuração do Gmail não está disponível no portal.",
  falha: "Não foi possível concluir a consulta. Nenhum documento foi marcado como faltante ou validado.",
};

export function RevisaoGmailPendencias({consulta, associacao, competencia, idsSemConsulta,
  limiteExcedido, configurado, ...envio}: Props) {
  const [buscando, setBuscando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [versaoRevisao, setVersaoRevisao] = useState(0);
  const [resultado, setResultado] = useState<{candidatos: CandidatoGmail[]; parcial: boolean} | null>(null);
  const [estado, setEstado] = useState("");
  const [revisados, setRevisados] = useState<number[]>([]);
  const [conferenciaManual, setConferenciaManual] = useState(false);
  const piloto = !!(associacao && competencia) && envio.destinatarios.length > 0;
  const achados = resultado?.candidatos ?? [];
  const retidos = new Set([...achados.map(a => a.colaboradorId), ...idsSemConsulta]);
  const bloqueados = piloto ? envio.destinatarios.flatMap((item, i) =>
    item.colaboradorId !== undefined && retidos.has(item.colaboradorId) && !revisados.includes(item.colaboradorId) ? [i] : []) : [];

  async function buscar() {
    if (enviando || buscando) return;
    setVersaoRevisao(v => v + 1);
    setBuscando(true);
    setEstado("");
    setResultado(null);
    setRevisados([]);
    setConferenciaManual(false);
    try {
      const resposta = await fetch("/api/admin/gmail/revisar", {method: "POST",
        headers: {"Content-Type": "application/json"}, body: JSON.stringify({consulta})});
      const dados = await resposta.json().catch(() => null);
      if (resposta.ok && dados?.estado === "consultado" && Array.isArray(dados.candidatos)) {
        setResultado(dados);
      } else {
        setEstado(dados?.estado && dados.estado in mensagens ? dados.estado : "falha");
      }
    } catch {
      setEstado("falha");
    } finally {
      setBuscando(false);
    }
  }

  return <>
    <details className="rounded-xl border border-emerald-200 bg-white p-4">
      <summary className="cursor-pointer font-bold text-emerald-900">Conferir anexos do Gmail antes de cobrar</summary>
      <div className="mt-3 space-y-3 text-sm">
        <p>Piloto para uma associação e uma competência encerrada. Os anexos sugeridos ficam aguardando revisão. A consulta não importa arquivos, não dá baixa e não envia cobranças.</p>
        {!associacao || !competencia ? <p>Selecione uma associação e apenas um mês nos filtros de Pendências.</p>
          : <p><strong>{associacao} · {competencia.slice(5)}/{competencia.slice(0, 4)}</strong></p>}
        {associacao && competencia && !envio.destinatarios.length && <p>Nenhuma cobrança com e-mail cadastrado neste filtro.</p>}
        <a className="inline-block font-bold text-emerald-800 underline" href="/api/admin/gmail#consulta-anexos" target="_blank" rel="noreferrer">
          Gerenciar autorização de leitura
        </a>
        {!configurado && <p>O Gmail não está configurado neste ambiente.</p>}
        {limiteExcedido && <p>O piloto consulta até 30 colaboradores por vez. Use o filtro por colaborador.</p>}
        {piloto && !!consulta && <button type="button" disabled={buscando || enviando}
          className="block rounded-lg bg-emerald-800 px-4 py-2 font-bold text-white disabled:opacity-50"
          onClick={buscar}>{buscando ? "Consultando…" : "Consultar anexos"}</button>}
        {estado && <p role="status" className="font-semibold text-amber-900">{mensagens[estado]}</p>}
        {piloto && (!!estado || !configurado) && <label className="flex items-start gap-2 font-semibold">
          <input type="checkbox" disabled={enviando || buscando} checked={conferenciaManual} onChange={e => { setConferenciaManual(e.target.checked); setVersaoRevisao(v => v + 1); }}/>
          Já conferi manualmente no Gmail os documentos deste filtro e posso revisar a lista de cobranças.
        </label>}
        {resultado && <div className="space-y-3" aria-live="polite">
          <p className="font-semibold">{achados.length ? achados.length + " anexo(s) para conferência." : "Nenhum anexo identificado nesta consulta."} Não encontrar um anexo não comprova que o documento não foi recebido.</p>
          {resultado.parcial && <p className="font-semibold text-amber-900">Consulta parcial. Para evitar cobrança precipitada, filtre por colaborador e consulte de novo.</p>}
          {achados.map((item, i) => <div className="rounded-lg border border-amber-200 bg-amber-50 p-3"
            key={item.colaboradorId + "-" + item.emailId + "-" + i}>
            <p className="font-bold">{item.nome} · {item.tipo === "nota" ? "Nota fiscal" : "Relatório"}</p>
            <p className="break-words">{item.arquivo}</p>
            <p>{item.observacao}</p>
            <a target="_blank" rel="noopener noreferrer" className="font-bold text-emerald-800 underline"
              href={"https://mail.google.com/mail/u/?authuser=" + encodeURIComponent(caixa) + "#all/" + item.emailId}>
              Abrir no Gmail · {new Date(item.recebidoEm).toLocaleDateString("pt-BR", {timeZone: "America/Sao_Paulo"})}
            </a>
          </div>)}
          {!resultado.parcial && !!retidos.size && <div className="space-y-2">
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
