export type TipoRevisao = "nota" | "prestacao";
export type PendenciaRevisao = {
  id: number;
  nome: string;
  email: string;
  associacao: string;
  vinculos: string[];
  tipos: TipoRevisao[];
};
export type AnexoGmail = { filename?: string; mimeType?: string; body?: { size?: number }; parts?: AnexoGmail[] };
export type CandidatoGmail = {
  colaboradorId: number; nome: string; tipo: TipoRevisao; arquivo: string;
  emailId: string; recebidoEm: string; observacao: string;
};
const meses = ["janeiro", "fevereiro", "marco", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const abreviacoes = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const pad = (n: number) => String(n).padStart(2, "0");
function tokens(valor: string) {
  return valor.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/([a-z])([0-9])/g, "$1 $2").replace(/([0-9])([a-z])/g, "$1 $2")
    .replace(/[^a-z0-9]+/g, " ").trim();
}
function contem(texto: string, termo: string) {
  return termo.length > 2 && (" " + texto + " ").includes(" " + termo + " ");
}
export const emailDeConsulta = /^[a-z0-9._+%-]+@[a-z0-9.-]+\.[a-z]{2,63}$/i;
export function remetenteDoCabecalho(from: string) {
  const limpo = from.trim();
  const comNome = limpo.match(/<([^<>]+)>$/);
  const email = (comNome ? comNome[1] : limpo).trim().toLowerCase();
  return emailDeConsulta.test(email) ? email : "";
}
export function tipoDoAnexo(arquivo: string): TipoRevisao | null {
  const extensao = arquivo.toLowerCase().match(/\.(pdf|docx|doc|xml)$/)?.[1];
  if (!extensao) return null;
  const nome = tokens(arquivo.slice(0, -extensao.length - 1));
  const nota = /\b(?:nota\s*fiscal|nf|nfs|nfse|nfe|danfe)\b/.test(nome);
  const relatorio = /\b(?:relat[oó]rio|relat[oó]riomensal|prestacao\s*(?:mensal|de\s*contas))\b/.test(nome);
  if (nota && relatorio) return null;
  if (nota && (extensao === "pdf" || extensao === "xml")) return "nota";
  if (relatorio && extensao !== "xml") return "prestacao";
  return null;
}
export function competenciasDoAnexo(arquivo: string) {
  const titulo = arquivo.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/([a-z])([0-9])/g, "$1 $2").replace(/([0-9])([a-z])/g, "$1 $2")
    .replace(/[^\w ./-]+/g, " ").replace(/_/g, " ");
  const encontradas = new Set<string>();
  for (const m of titulo.matchAll(/(?<!\d)(20\d{2})[ .\/-]+(0[1-9]|1[0-2])(?!\d)/g))
    encontradas.add(m[1] + "-" + m[2]);
  for (const m of titulo.matchAll(/(?<!\d)(0?[1-9]|1[0-2])[ .\/-]+(20\d{2})(?!\d)/g))
    encontradas.add(m[2] + "-" + pad(Number(m[1])));
  const t = tokens(titulo).split(" ");
  for (let i = 0; i < t.length; i++) {
    const mes = Math.max(meses.indexOf(t[i]), abreviacoes.indexOf(t[i]));
    if (mes < 0) continue;
    const vizinhos = [t[i + 1] === "de" ? t[i + 2] : t[i + 1], t[i - 1]];
    for (const ano of vizinhos) if (/^20\d{2}$/.test(ano || ""))
      encontradas.add(ano + "-" + pad(mes + 1));
  }
  return [...encontradas].sort();
}
export function arquivosDaMensagem(part: AnexoGmail | undefined, nivel = 0): string[] {
  if (!part || nivel > 4 || part.mimeType === "message/rfc822") return [];
  const arquivo = part.filename && (part.body?.size ?? 0) > 0 ? [part.filename.slice(0, 255)] : [];
  return [...arquivo, ...(part.parts ?? []).flatMap(p => arquivosDaMensagem(p, nivel + 1))];
}
type Entrada = { id: string; labels?: string[]; from: string; recebidoEm: string; arquivos: string[] };
export function sugerirAnexos(
  mensagem: Entrada, pendencias: PendenciaRevisao[], competencia: string,
): CandidatoGmail[] {
  if (!/^[A-Za-z0-9_-]{5,64}$/.test(mensagem.id) ||
      mensagem.labels?.some(id => ["SENT", "DRAFT", "SPAM", "TRASH"].includes(id))) return [];
  const email = remetenteDoCabecalho(mensagem.from);
  // Remetentes compartilhados não identificam um colaborador de forma única.
  const pessoas = pendencias.filter(p => p.email === email);
  if (!email || new Set(pessoas.map(p => p.id)).size !== 1) return [];
  const competenciaAno = competencia.slice(0, 4);
  const saida: CandidatoGmail[] = [];
  for (const pessoa of pessoas) for (const arquivo of new Set(mensagem.arquivos)) {
    const tipo = tipoDoAnexo(arquivo);
    if (!tipo || !pessoa.tipos.includes(tipo)) continue;
    const competencias = competenciasDoAnexo(arquivo);
    if (competencias.length && !competencias.some(c => c.startsWith(competenciaAno + "-"))) continue;
    const mencoes = pessoa.vinculos.filter(v => contem(tokens(arquivo), tokens(v)));
    if (mencoes.length && !mencoes.includes(pessoa.associacao)) continue;
    const observacoes = [];
    if (competencias.length !== 1 || competencias[0] !== competencia)
      observacoes.push("Competência não confirmada pelo nome do arquivo");
    if (pessoa.vinculos.length !== 1 && mencoes.length !== 1)
      observacoes.push("Associação não identificada no nome do arquivo");
    observacoes.push("Confirme os dados no conteúdo antes de lançar ou cobrar");
    saida.push({colaboradorId: pessoa.id, nome: pessoa.nome, tipo, arquivo, emailId: mensagem.id,
      recebidoEm: mensagem.recebidoEm, associacao: pessoa.associacao, competencia, observacao: observacoes.join(". ") + "."});
  }
  return saida;
}
