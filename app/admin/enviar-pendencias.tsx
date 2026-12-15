"use client";

import { useEffect, useRef, useState } from "react";

type Destinatario = { nome: string; destinatario: string };
type Estado = "enviado" | "falha" | "incerto";
const principal = "arranjosprodutivos2026@gmail.com";
const textos = {enviado: "Enviado", falha: "Falhou", incerto: "Sem confirmação"};

export function EnviarPendencias({ contas, destinatarios, comprovante, semEmail, bloqueados = [], exigeConsulta = false, aoEnviar, versaoRevisao = 0 }: {
  contas: string[];
  destinatarios: Destinatario[];
  comprovante: string;
  semEmail: number;
  bloqueados?: number[];
  exigeConsulta?: boolean;
  aoEnviar?: (emAndamento: boolean) => void;
  versaoRevisao?: number;
}) {
  const [conta, setConta] = useState(contas.includes(principal) ? principal : contas[0] ?? "");
  const [resultados, setResultados] = useState<Record<number, Estado>>({});
  const [motivos, setMotivos] = useState<Record<number, string>>({});
  const [enviando, setEnviando] = useState(false);
  const [mensagem, setMensagem] = useState("");
  const [confirmacao, setConfirmacao] = useState("");
  const assinaturaRevisao = comprovante.slice(-43) + ":" + versaoRevisao + ":" + bloqueados.join(",");
  const confirmado = !exigeConsulta && confirmacao === assinaturaRevisao;
  const emAndamento = useRef(false);
  const loteAtivo = useRef<{valido: boolean} | null>(null);
  useEffect(() => {
    const lote = {valido: true};
    loteAtivo.current = lote;
    return () => { lote.valido = false; };
  }, [comprovante, destinatarios]);
  const enviados = Object.values(resultados).filter(estado => estado === "enviado").length;
  const restantes = destinatarios.filter((_, i) => !bloqueados.includes(i) && (!resultados[i] || resultados[i] === "falha")).length;

  async function enviar() {
    const lote = loteAtivo.current;
    if (!confirmado || exigeConsulta || emAndamento.current || !lote?.valido) return;
    emAndamento.current = true;
    setEnviando(true);
    aoEnviar?.(true);
    setConfirmacao("");
    setMensagem("");
    try {
      for (let indice = 0; indice < destinatarios.length; indice++) {
        if (!lote.valido) return;
        if (bloqueados.includes(indice) || resultados[indice] === "enviado" || resultados[indice] === "incerto") continue;
        setMensagem(`Processando ${indice + 1} de ${destinatarios.length}…`);
        let resposta: Response;
        try {
          resposta = await fetch("/api/admin/gmail/enviar", {
            method: "POST", headers: {"Content-Type": "application/json"},
            body: JSON.stringify({ comprovante, remetente: conta, indice }),
          });
        } catch {
          if (!lote.valido) return;
          setResultados(atual => ({...atual, [indice]: "incerto"}));
          setMensagem("Conexão interrompida. Confira a pasta Enviados antes de repetir a mensagem sem confirmação.");
          return;
        }
        const dados = await resposta.json().catch(() => null);
        if (!lote.valido) return;
        if (dados?.estado === "reconectar") {
          setMensagem("Reconecte a conta remetente e marque “Enviar e-mail no seu nome” na autorização do Google.");
          return;
        }
        if (dados?.estado === "expirado") {
          setMensagem("A revisão expirou. Consulte novamente as pendências antes de iniciar outro lote.");
          return;
        }
        if (dados?.estado === "enviado" || dados?.estado === "falha" || dados?.estado === "incerto") {
          setResultados(atual => ({...atual, [indice]: dados.estado}));
          setMotivos(atual => ({...atual, [indice]: dados.motivo ?? ""}));
          if (dados.interromper) {
            setMensagem(dados.motivo ?? "O Gmail interrompeu o envio. Confira a conta remetente.");
            return;
          }
        } else {
          setResultados(atual => ({...atual, [indice]: "incerto"}));
          setMensagem("O painel não confirmou o envio. Confira a pasta Enviados.");
          return;
        }
      }
      setMensagem("Processamento concluído. Confira o resultado de cada mensagem.");
    } finally {
      emAndamento.current = false;
      if (lote.valido) {
        setEnviando(false);
        aoEnviar?.(false);
      }
    }
  }

  return <details className="rounded-xl border border-emerald-200 bg-white p-4">
    <summary className="cursor-pointer font-bold text-emerald-900">Enviar pendências por e-mail</summary>
    <div className="mt-3 grid gap-3">
      <a href="/api/admin/gmail" target="_blank" rel="noreferrer" className="font-bold text-emerald-800 underline">Incluir conta de e-mail</a>
      {!contas.length && <p>Conecte uma conta remetente e recarregue o painel.</p>}
      {!!contas.length && <label className="grid gap-1 font-semibold">
        Conta remetente
        <select className="w-fit rounded-lg border bg-white p-2" value={conta} disabled={enviando} onChange={e => {
          setConta(e.target.value);
          setConfirmacao("");
        }}>
          {contas.map(email => <option key={email}>{email}</option>)}
        </select>
      </label>}
      <p>{destinatarios.length} colaborador(es) com e-mail válido. {semEmail > 0 && `${semEmail} sem e-mail válido.`}</p>
      {!!destinatarios.length && <ul aria-label="Destinatários" className="max-h-64 overflow-auto divide-y rounded-lg border px-3">
        {destinatarios.map(({nome, destinatario}, indice) =>
          <li key={indice} className="py-2 text-sm">{nome} · {destinatario}{bloqueados.includes(indice) && " · Retido para revisão do Gmail"}{resultados[indice] && ` · ${textos[resultados[indice]]}`}{motivos[indice] && ` · ${motivos[indice]}`}</li>)}
      </ul>}
      <p role="status">{mensagem} {enviados > 0 && `${enviados} enviado(s).`}</p>
      {exigeConsulta && <p>Conclua a consulta de anexos antes de enviar cobranças neste recorte.</p>}
      {conta && restantes > 0 && !exigeConsulta && <div className="grid gap-2">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={confirmado} disabled={enviando} onChange={e => setConfirmacao(e.target.checked ? assinaturaRevisao : "")} />
          Conferi a conta remetente e os destinatários.
        </label>
        <button type="button" disabled={enviando || !confirmado} onClick={enviar}
          className="w-fit rounded-lg bg-emerald-800 px-4 py-2 font-bold text-white disabled:opacity-50">
          {enviando ? "Enviando…" : `Enviar ${restantes} e-mail(s) individualmente`}
        </button>
      </div>}
    </div>
  </details>;
}
