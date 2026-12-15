import { gmailConfig, listarRemetentes, prepararEnvio } from "@/lib/gmail-pendencias";
import { EnviarPendencias } from "./enviar-pendencias";
import { RevisaoGmailPendencias } from "./revisao-gmail-pendencias";
import { prepararConsultaGmail } from "@/lib/gmail-revisao";
import { emailDeConsulta, type PendenciaRevisao } from "@/lib/gmail-revisao-candidatos";
import PdfMudas from "./pdf-mudas";
import { listarAtividadesDeMudasOficiais } from "@/db/entregas-mudas";
import PesquisaNotasPdf from "./pesquisa-notas-pdf";
import BaixarPdf from "./baixar-pdf";
import {emailDePendencias,type PendenciaEmail} from "@/lib/email-pendencias";
import ModuloRecolhivel from "./modulo-recolhivel";
import { normalizarNomeAssociacao } from "@/lib/nome-associacao";
import { competenciasEncerradas, ativoNaCompetencia } from "@/lib/vinculo-colaborador";
import {formatarQuantidade} from "@/lib/quantidade";
import {formatarMoeda} from "@/lib/moeda";
import ClassificarNota from "./classificar-nota";
import { categoriaDaNota } from "@/lib/classificacao-notas";
import { redirect } from "next/navigation";
import { Download, FileCheck2, FileClock, Plus, Printer, Users } from "lucide-react";
import { getDb } from "@/db";
import { associacoes, colaboradores, documentosAssociacao, planosTrabalho, prestacoes, usuariosAcesso } from "@/db/schema";
import { getAdminUser, isAdminEmail } from "@/lib/admin";
import AssociacoesClient from "./associacoes-client";
import UsuariosAcesso from "./usuarios-acesso-client";
import SenhaAdmin from "./senha-admin-client";
import AderesPdfForm from "./aderes-pdf-form";
import OficiosAnexosForm from "./oficios-anexos-form";
import CompetenciasFiltro from "./competencias-filtro";
import ContadorHoras from "./contador-horas";
import SituacaoPendenciasFiltro from "./situacao-pendencias-filtro";
import DocumentosAssociacaoAdmin from "./documentos-associacao-admin";
import ColaboradorAcoes from "./colaborador-acoes";
import PrestacaoAcoes from "./prestacao-acoes";
import { associacoesDoColaborador, avaliarNotasServico, chaveArquivoNotaServico, chaveAssociacaoNota, listarNotasServicoPendentes, type ArquivoNotaServico, type VinculoNotaServico } from "@/lib/notas-servico";
import { ehEntregaMudas, quantidadeEntregue, tipoMudaEntregue } from "@/lib/entregas-mudas";
import {and,count,eq,inArray,or,sql} from "drizzle-orm";
import { vinculoNotaNasCompetencias } from "@/db/vinculo-nota";
import { BotaoConviteAgenda } from "./agenda-entregas/convite-agenda";
import { carregarAgenda } from "@/lib/agenda-entregas-store";
import { mesclarAgenda, ordenarAgenda } from "@/lib/agenda-entregas";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { chaveMunicipio, mapaAssociacoesPorMunicipio } from "@/lib/associacoes-municipios";

export const dynamic="force-dynamic";
// CENTRAL DE PDFS - PUBLICAÇÃO 24/09/2026

function competenciaAtual(agora = new Date()) {
  const partes = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit",
  }).formatToParts(agora);
  return [partes.find(parte => parte.type === "year")?.value, partes.find(parte => parte.type === "month")?.value].join("-");
}
function formatarData(data:string){const partes=data.split("-");return partes.length===3?`${partes[2]}/${partes[1]}/${partes[0]}`:data;}
type ArquivoAssociacao={documentoId?:number;vinculoPrestacao?:VinculoNotaServico;competenciaEnvio?:string;competenciaInicio?:string;competenciaFim?:string;prestador?:string;cnpjPrestador?:string;competencia?:string;aviso?:string;categoriaNota?:string;numeroNota?:string;key?:string;nome?:string;tipo?:string;descricao?:string;quantidade?:string;valor?:string;dataEmissao?:string};
function grupoNota(arquivo:ArquivoAssociacao){const categoria=categoriaDaNota(arquivo);return categoria==="mudas"?"COMPRA DE MUDAS":categoria==="servico"?"SERVIÇO":"OUTRAS NOTAS / NÃO IDENTIFICADAS";}
const gruposDocumentos=["EXTRATO","SERVIÇO","COMPRA DE MUDAS","OUTRAS NOTAS / NÃO IDENTIFICADAS"] as const;
function arquivosAssociacao(valor:string){try{const dados=JSON.parse(valor);return Array.isArray(dados)?dados.filter((item):item is ArquivoAssociacao=>!!item&&typeof item==="object"):[];}catch{return [];}}
function rotuloArquivo(nome:string){
  const normalizado=nome.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLocaleLowerCase("pt-BR");
  if(/comprovante|pix|pagamento|transferencia/.test(normalizado))return "COMPROVANTE DE PAGAMENTO";
  if(/nota|nf[se]?\b|danfe/.test(normalizado))return "NOTA FISCAL";
  if(/extrato/.test(normalizado))return "EXTRATO BANCÁRIO";
  if(/recibo/.test(normalizado))return "RECIBO";
  if(/contrato|termo/.test(normalizado))return "CONTRATO OU TERMO";
  return "DOCUMENTO FINANCEIRO";
}
const formatarValor=formatarMoeda;
const gruposNavegacao=[
  {titulo:"ACOMPANHAMENTO",itens:[["resumo","RESUMO E MUDAS"],["pendencias","PENDÊNCIAS"],["horas","CONTADOR DE HORAS"],["agenda-entregas","AGENDA DE ENTREGAS"],["transparencia","TRANSPARÊNCIA"],["conferencia-extratos","CONFERÊNCIA EXTRATO / NOTAS"]]},
  {titulo:"EXECUÇÃO MENSAL",itens:[["planos","PLANOS"],["prestacoes","PRESTAÇÕES"],["importar-relatorios","IMPORTAR RELATÓRIOS"]]},
  {titulo:"ADERES E RELATÓRIOS",itens:[["envio-doc-associacao","ENVIO DOC. ASSOCIAÇÃO"],["documentos-associacoes","ADERES"],["pdfs","GERAR PDFS"],["oficios-anexos","OFÍCIO E ANEXOS"]]},
  {titulo:"COMUNICAÇÃO",itens:[["imprensa","IMPRENSA"],["agenda-comunicacao","AGENDA DE ENTREGAS"]]},
  {titulo:"CADASTROS E ACESSOS",itens:[["associacoes","ASSOCIAÇÕES"],["usuarios","COLABORADORES"],["agricultores","CADASTRO DE AGRICULTORES"],["acessos","USUÁRIOS E SENHAS"]]},
] as const;
const titulosAbas:Record<string,{titulo:string;descricao:string}>={
  "agenda-comunicacao":{titulo:"AGENDA DE ENTREGAS",descricao:"PROGRAMAÇÃO DE ENTREGAS CONFIRMADAS."},
  imprensa:{titulo:"IMPRENSA",descricao:"INFORMAÇÕES DO PROJETO PARA VEÍCULOS DE COMUNICAÇÃO."},
  resumo:{titulo:"RESUMO E ENTREGAS DE MUDAS",descricao:"VISÃO GERAL DAS ENTREGAS, USUÁRIOS E DOCUMENTOS."},
  horas:{titulo:"CONTADOR DE HORAS",descricao:"CONSULTE O TOTAL DE HORAS POR COLABORADOR NO PERÍODO."},
  pendencias:{titulo:"PENDÊNCIAS",descricao:"ACOMPANHE O QUE AINDA PRECISA SER ENTREGUE."},
  planos:{titulo:"PLANOS DE TRABALHO",descricao:"CONSULTE OS PLANOS NAS COMPETÊNCIAS SELECIONADAS."},
  prestacoes:{titulo:"PRESTAÇÕES DE CONTAS",descricao:"CONSULTE AS PRESTAÇÕES E SEUS DOCUMENTOS."},
  "documentos-associacoes":{titulo:"ADERES",descricao:"DOCUMENTOS DAS ASSOCIAÇÕES E PRESTAÇÃO OFICIAL."},
  "envio-doc-associacao":{titulo:"ENVIO DOC. ASSOCIAÇÃO",descricao:"ENVIE EXTRATOS BANCÁRIOS E NOTAS FISCAIS PARA CADA ASSOCIAÇÃO."},
  "oficios-anexos":{titulo:"OFÍCIO E ANEXOS",descricao:"PRESTAÇÃO DE CONTAS FINAL POR ASSOCIAÇÃO."},
  pdfs:{titulo:"CENTRAL DE ARQUIVOS",descricao:"GERE OS PDFS E PLANILHAS DISPONÍVEIS NO SISTEMA."},
  associacoes:{titulo:"ASSOCIAÇÕES",descricao:"CADASTRE E ATUALIZE AS ASSOCIAÇÕES DO PROJETO."},
  usuarios:{titulo:"COLABORADORES",descricao:"CONSULTE OS CADASTROS DA EQUIPE POR ASSOCIAÇÃO E CARGO."},
  acessos:{titulo:"USUÁRIOS E SENHAS",descricao:"ADMINISTRE ACESSOS E SENHAS DO SISTEMA."},
};
const atalhosInternos:Record<string,Array<[string,string,string]>>={
  resumo:[["#indicadores","INDICADORES","NÚMEROS GERAIS"],["#entregas","ENTREGAS DE MUDAS","CONSOLIDADO E TOTAIS"],["#editar-entregas","EDITAR ENTREGAS","CORRIGIR OU EXCLUIR"]],
  pdfs:[["#pdfs-cadastros","CADASTROS","ASSOCIAÇÕES E AGRICULTORES"],["#pdfs-aderes","ADERES","PDF E PLANILHAS OFICIAIS"],["#pdfs-individuais","INDIVIDUAIS","PLANOS E PRESTAÇÕES"],["#pdfs-notas","NOTAS FISCAIS","PESQUISA POR TIPO"]],
  "envio-doc-associacao":[["#envio-documentos","ENVIAR DOCUMENTOS","EXTRATOS E NOTAS FISCAIS"]],
  "documentos-associacoes":[["#resumo-documentos","RESUMO DOS ARQUIVOS","LEITURA POR ASSOCIAÇÃO"],["#lista-documentos","DOCUMENTOS RECEBIDOS","VISUALIZAR E GERAR PDF"]],
  associacoes:[["#cadastro-associacao","CADASTRO","DADOS DA ASSOCIAÇÃO"],["#relatorios-associacoes","RELATÓRIOS","PDF E PLANO DE TRABALHO"],["#lista-associacoes","ASSOCIAÇÕES CADASTRADAS","EDITAR OU DESATIVAR"]],
  planos:[["#lista-planos","PLANOS","ARQUIVOS POR COMPETÊNCIA"],["#resumo-equipe","EQUIPE E DOCUMENTOS","CARGOS E VALIDADES"]],
  acessos:[["#lista-acessos","ACESSOS","LIBERAR, BLOQUEAR OU ALTERAR"],["#criar-administrador","ADMINISTRADORES","CRIAR NOVO ACESSO"]],
  pendencias:[["#pendencias-documentais","PRESTAÇÕES E NOTAS","SITUAÇÃO POR COLABORADOR"]],
};

export default async function AdminPage({searchParams}:{searchParams:Promise<{competencia?:string;competencias?:string|string[];mudas?:string;aba?:string;associacaoDocumentos?:string;paginaDocumentos?:string;paginaPrestacoes?:string;associacaoPrestacoes?:string;colaboradorPrestacoes?:string;tipoDocumento?:string;associacaoPendencias?:string;colaboradorPendencias?:string;situacaoPendencias?:string;pesquisa?:string;pesquisaPdf?:string;pesquisaNota?:string;tipoNota?:string}>}){
  const perfil=await getChatGPTUser({aceitarComunicacao:true});const admin=perfil&&(isAdminEmail(perfil.email)||perfil.role==="admin")?perfil:null;const acessoAderes=perfil?.role==="aderes";const acessoComunicacao=perfil?.role==="comunicacao"&&!admin;if(!perfil||(!admin&&!acessoAderes&&!acessoComunicacao))redirect("/");
  const params=await searchParams;const recebidas=Array.isArray(params.competencias)?params.competencias:params.competencias?[params.competencias]:[];const competenciasSelecionadas=[...new Set([...recebidas,...(params.competencia?[params.competencia]:[])])].filter(valor=>/^\d{4}-\d{2}$/.test(valor)).sort();
  const atual = competenciaAtual();
  const competencia = competenciasSelecionadas[0] ?? atual;
  if (!competenciasSelecionadas.length) {
    const ano = atual.slice(0, 4);
    for (let mes = 1; mes <= 12; mes++) competenciasSelecionadas.push(`${ano}-${String(mes).padStart(2, "0")}`);
  }
  const rotuloCompetencias=competenciasSelecionadas.join(" · ");const queryCompetencias=competenciasSelecionadas.map(valor=>`competencias=${encodeURIComponent(valor)}`).join("&");const abasAderes = new Set(["documentos-associacoes", "oficios-anexos"]);
  const mesesEncerrados = competenciasEncerradas(competenciasSelecionadas);
  const abasValidas = acessoComunicacao ? new Set(["imprensa","agenda-comunicacao"]) : acessoAderes ? abasAderes : new Set(Object.keys(titulosAbas));
  const aba = params.aba && abasValidas.has(params.aba) ? params.aba : acessoComunicacao ? "imprensa" : acessoAderes ? "documentos-associacoes" : "resumo";
  const menu = acessoComunicacao ? gruposNavegacao.filter(grupo => grupo.titulo === "COMUNICAÇÃO") : acessoAderes
    ? gruposNavegacao.filter(grupo => grupo.itens.some(([id]) => abasAderes.has(id)))
    : gruposNavegacao;
  const db=getDb();
  // Cada módulo consulta apenas os dados que realmente utiliza. Isso mantém a
  // página dentro do limite de CPU do Cloudflare Worker, inclusive no celular.
  const filtroAssociacaoDocumentos=aba==="documentos-associacoes"?String(params.associacaoDocumentos||"").trim():"";
  const usaPlanos=aba==="planos";
  const usaPrestacoes=new Set(["resumo","pendencias","pdfs","documentos-associacoes"]).has(aba);
  const usaCompetencias=new Set(["resumo","pdfs","prestacoes","planos","documentos-associacoes","pendencias","horas"]).has(aba);
  const [usuarios,todosPlanos,todasPrestacoes,listaAssociacoes,acessos,documentosDasAssociacoes,competenciasPlanos,competenciasPrestacoes,competenciasDocumentos,atividadesMudasOficiais,notasParaResumo,extratosParaCadastro]=await Promise.all([
    acessoComunicacao ? Promise.resolve([]) : db.select({id:colaboradores.id,authUserId:colaboradores.authUserId,email:colaboradores.email,nomeCompleto:colaboradores.nomeCompleto,cargo:colaboradores.cargo,associacao:colaboradores.associacao,associacoesJson:colaboradores.associacoesJson,municipiosAtendidosJson:colaboradores.municipiosAtendidosJson,mei:colaboradores.mei,nomeEmpresarial:colaboradores.nomeEmpresarial,cftaCrea:colaboradores.cftaCrea,documentoValidade:colaboradores.documentoValidade,dataAdmissao:colaboradores.dataAdmissao,dataSaida:colaboradores.dataSaida}).from(colaboradores),
    usaPlanos?db.select({id:planosTrabalho.id,authUserId:planosTrabalho.authUserId,competencia:planosTrabalho.competencia,associacao:planosTrabalho.associacao,status:planosTrabalho.status,atualizadoEm:planosTrabalho.atualizadoEm}).from(planosTrabalho).where(inArray(planosTrabalho.competencia,competenciasSelecionadas)):Promise.resolve([]),
    usaPrestacoes?db.select({id:prestacoes.id,authUserId:prestacoes.authUserId,competencia:prestacoes.competencia,associacao:prestacoes.associacao,status:prestacoes.status,atualizadoEm:prestacoes.atualizadoEm}).from(prestacoes).where(inArray(prestacoes.competencia,competenciasSelecionadas)):Promise.resolve([]),
    db.select().from(associacoes),
    aba==="acessos"?db.select().from(usuariosAcesso):Promise.resolve([]),
    aba==="documentos-associacoes"?db.select().from(documentosAssociacao).where(and(filtroAssociacaoDocumentos?eq(documentosAssociacao.associacao,filtroAssociacaoDocumentos):undefined,or(inArray(documentosAssociacao.competencia,competenciasSelecionadas),vinculoNotaNasCompetencias(competenciasSelecionadas)))):Promise.resolve([]),
    usaCompetencias?db.select({competencia:planosTrabalho.competencia}).from(planosTrabalho).groupBy(planosTrabalho.competencia):Promise.resolve([]),
    usaCompetencias?db.select({competencia:prestacoes.competencia}).from(prestacoes).groupBy(prestacoes.competencia):Promise.resolve([]),
    usaCompetencias?db.select({competencia:documentosAssociacao.competencia}).from(documentosAssociacao).groupBy(documentosAssociacao.competencia):Promise.resolve([]),
    (aba==="resumo"||aba==="imprensa")?listarAtividadesDeMudasOficiais():Promise.resolve([]),
    aba==="resumo"?db.select({associacao:documentosAssociacao.associacao,competencia:documentosAssociacao.competencia,notasFiscaisJson:documentosAssociacao.notasFiscaisJson}).from(documentosAssociacao):Promise.resolve([]),
    aba==="associacoes" ? db.select({associacao: documentosAssociacao.associacao, competencia: documentosAssociacao.competencia, extratosJson: documentosAssociacao.extratosJson}).from(documentosAssociacao) : Promise.resolve([])
  ]);
  type ExtratoCadastro = {key: string; nome: string; inicio: string; fim: string};
  const extratosPorAssociacao = new Map<string, Map<string, ExtratoCadastro>>();
  for (const registro of extratosParaCadastro) {
    const lista = extratosPorAssociacao.get(registro.associacao) ?? new Map<string, ExtratoCadastro>();
    for (const arquivo of arquivosAssociacao(registro.extratosJson)) {
      if (!arquivo.key) continue;
      const inicio = arquivo.competenciaInicio || registro.competencia;
      const fim = arquivo.competenciaFim || registro.competencia;
      const anterior = lista.get(arquivo.key);
      lista.set(arquivo.key, {key: arquivo.key, nome: arquivo.nome || "Extrato bancário", inicio: anterior && anterior.inicio < inicio ? anterior.inicio : inicio, fim: anterior && anterior.fim > fim ? anterior.fim : fim});
    }
    extratosPorAssociacao.set(registro.associacao, lista);
  }
  const pesquisa=String(params.pesquisa||"").trim();const termoPesquisa=pesquisa.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLocaleUpperCase("pt-BR");
  const usuariosFiltrados=termoPesquisa?usuarios.filter(u=>[u.nomeCompleto,u.email,u.cargo,u.associacao,u.associacoesJson,u.municipiosAtendidosJson,u.mei,u.nomeEmpresarial,u.cftaCrea].some(valor=>String(valor||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLocaleUpperCase("pt-BR").includes(termoPesquisa))):usuarios;
  const colaboradoresPorId=new Map(usuarios.map(usuario=>[usuario.authUserId,usuario]));
  const colaboradoresPorEmail=new Map(usuarios.map(usuario=>[usuario.email.trim().toLowerCase(),usuario]));
  const acessosDetalhados=acessos.map(acesso=>{const colaborador=colaboradoresPorId.get(acesso.id)||colaboradoresPorEmail.get(acesso.email.trim().toLowerCase());let associacoesColaborador:string[]=[];try{associacoesColaborador=JSON.parse(colaborador?.associacoesJson||"[]");}catch{}if(!associacoesColaborador.length&&colaborador?.associacao)associacoesColaborador=[colaborador.associacao];const associacao=associacoesColaborador.join(", ")||acesso.associacao||null;return{...acesso,nomeCompleto:acesso.nome||colaborador?.nomeCompleto||acesso.associacao||"SEM CADASTRO DE COLABORADOR",associacao};}).sort((a,b)=>(a.associacao||"SEM ASSOCIAÇÃO").localeCompare(b.associacao||"SEM ASSOCIAÇÃO","pt-BR")||a.nomeCompleto.localeCompare(b.nomeCompleto,"pt-BR"));
  const nomes=new Map(usuarios.map(u=>[u.authUserId,u]));const planos=todosPlanos.filter(p=>competenciasSelecionadas.includes(p.competencia));const relatorios=todasPrestacoes.filter(p=>competenciasSelecionadas.includes(p.competencia));
  function agruparPorAssociacao<T extends {associacao:string;authUserId:string;competencia:string}>(registros:T[]){
    const comparar=new Intl.Collator("pt-BR").compare;
    const grupos=new Map<string,T[]>();
    for(const registro of registros){const associacao=normalizarNomeAssociacao(registro.associacao);const lista=grupos.get(associacao)||[];lista.push(registro);grupos.set(associacao,lista);}
    return [...grupos.entries()].sort(([a],[b])=>comparar(a,b)).map(([associacao,registros])=>({associacao,registros:registros.sort((a,b)=>comparar(nomes.get(a.authUserId)?.nomeCompleto||a.authUserId,nomes.get(b.authUserId)?.nomeCompleto||b.authUserId)||comparar(a.competencia,b.competencia))}));
  }
  const planosPorAssociacao=aba==="planos"?agruparPorAssociacao(planos):[];
  const associacaoPrestacoes=typeof params.associacaoPrestacoes==="string"?params.associacaoPrestacoes.trim():"";
  const colaboradorPrestacoes=typeof params.colaboradorPrestacoes==="string"?params.colaboradorPrestacoes.trim():"";
  const normalizarPesquisa=(texto:string)=>texto.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLocaleLowerCase("pt-BR").replace(/\s+/g," ");
  const termoColaborador=normalizarPesquisa(colaboradorPrestacoes);
  const porCompetencia = inArray(prestacoes.competencia, competenciasSelecionadas);
  const contarPorAssociacao = (filtro: ReturnType<typeof and>) => db.select({
    associacao:prestacoes.associacao,total:count(),
  }).from(prestacoes).where(filtro).groupBy(prestacoes.associacao);
  const associacoesComPrestacoes = aba === "prestacoes" ? await contarPorAssociacao(porCompetencia) : [];
  const opcoesAssociacaoPrestacoes = [...new Set(associacoesComPrestacoes.map(r=>normalizarNomeAssociacao(r.associacao)))]
    .sort((a,b)=>a.localeCompare(b,"pt-BR"));
  const totalPrestacoesDoPeriodo = associacoesComPrestacoes.reduce((soma,r)=>soma+r.total,0);
  const idsCorrespondentes = termoColaborador
    ? usuarios.filter(u=>normalizarPesquisa(u.nomeCompleto || u.authUserId).includes(termoColaborador)).map(u=>u.authUserId)
    : [];
  const associacoesCorrespondentes = associacoesComPrestacoes
    .filter(r=>normalizarNomeAssociacao(r.associacao)===associacaoPrestacoes).map(r=>r.associacao);
  const filtroPrestacoes = and(
    porCompetencia,
    associacaoPrestacoes ? sql`${prestacoes.associacao} in (select value from json_each(${JSON.stringify(associacoesCorrespondentes)}))` : undefined,
    termoColaborador ? sql`(
      ${prestacoes.authUserId} in (select value from json_each(${JSON.stringify(idsCorrespondentes)}))
      or (not exists (select 1 from ${colaboradores} where ${colaboradores.authUserId} = ${prestacoes.authUserId})
        and instr(lower(${prestacoes.authUserId}), ${termoColaborador}) > 0)
    )` : undefined,
  );
  const gruposFiltrados = aba === "prestacoes" && (associacaoPrestacoes || termoColaborador)
    ? await contarPorAssociacao(filtroPrestacoes) : associacoesComPrestacoes;
  const contagemPorAssociacao = new Map<string,number>();
  for (const grupo of gruposFiltrados) {
    const nome = normalizarNomeAssociacao(grupo.associacao);
    contagemPorAssociacao.set(nome,(contagemPorAssociacao.get(nome) ?? 0)+grupo.total);
  }
  const totalPrestacoesListadas = gruposFiltrados.reduce((soma,r)=>soma+r.total,0);
  const tamanhoPaginaPrestacoes = 25;
  const totalPaginasPrestacoes = Math.max(1,Math.ceil(totalPrestacoesListadas/tamanhoPaginaPrestacoes));
  const paginaPrestacoesPedida = Number(params.paginaPrestacoes);
  const paginaPrestacoes = Number.isSafeInteger(paginaPrestacoesPedida)
    ? Math.max(1,Math.min(totalPaginasPrestacoes,paginaPrestacoesPedida)) : 1;
  const inicioPrestacoes = (paginaPrestacoes-1)*tamanhoPaginaPrestacoes;
  const fimPrestacoes = Math.min(inicioPrestacoes+tamanhoPaginaPrestacoes,totalPrestacoesListadas);
  const ordemAssociacoes = JSON.stringify(Object.fromEntries(associacoesComPrestacoes
    .map(r=>[r.associacao,opcoesAssociacaoPrestacoes.indexOf(normalizarNomeAssociacao(r.associacao))])));
  const registrosPagina = aba === "prestacoes" && totalPrestacoesListadas > 0
    ? await db.select({id:prestacoes.id,authUserId:prestacoes.authUserId,competencia:prestacoes.competencia,
        associacao:prestacoes.associacao,status:prestacoes.status,atualizadoEm:prestacoes.atualizadoEm})
      .from(prestacoes).leftJoin(colaboradores,eq(colaboradores.authUserId,prestacoes.authUserId))
      .where(filtroPrestacoes)
      .orderBy(sql`(select value from json_each(${ordemAssociacoes}) where key = ${prestacoes.associacao})`,
        sql`coalesce(${colaboradores.nomeCompleto},${prestacoes.authUserId}) collate nocase`,prestacoes.competencia,prestacoes.id)
      .limit(tamanhoPaginaPrestacoes).offset(inicioPrestacoes)
    : [];
  const prestacoesPorAssociacao = agruparPorAssociacao(registrosPagina).map(grupo=>({
    ...grupo,total:contagemPorAssociacao.get(grupo.associacao) ?? grupo.registros.length,
  }));
  const hrefPrestacoes=(pagina:number)=>`/admin?aba=prestacoes&${queryCompetencias}&paginaPrestacoes=${pagina}&associacaoPrestacoes=${encodeURIComponent(associacaoPrestacoes)}&colaboradorPrestacoes=${encodeURIComponent(colaboradorPrestacoes)}`;
  const pesquisaPdf=String(params.pesquisaPdf||"").trim();const termoPdf=pesquisaPdf.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLocaleUpperCase("pt-BR");
  const relatoriosPdf=termoPdf?relatorios.filter(r=>{const u=nomes.get(r.authUserId);return [u?.nomeCompleto,u?.email,u?.cargo,r.associacao,r.competencia].some(valor=>String(valor||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLocaleUpperCase("pt-BR").includes(termoPdf));}):relatorios;
  // As atividades podem reunir milhares de registros históricos. Só percorremos
  // o JSON completo na aba de mudas e quando o relatório contém esse tipo de
  // atividade, evitando exceder o limite de CPU do Cloudflare Worker.
  const chaveAssociacaoPendencia=(valor:string|null|undefined)=>normalizarNomeAssociacao(valor||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^A-Z0-9]/gi,"").toUpperCase();
  const associacoesVinculadas=(usuario:typeof usuarios[number])=>{let lista:string[]=[];try{const dados=JSON.parse(usuario.associacoesJson||"[]");if(Array.isArray(dados))lista=dados.filter((item):item is string=>typeof item==="string"&&!!item.trim());}catch{}if(!lista.length&&usuario.associacao)lista=[usuario.associacao];return [...new Set(lista.map(normalizarNomeAssociacao).filter(Boolean))];};
  const chavePrestacaoPendencia=(authUserId:string,mes:string,associacao:string|null)=>`${authUserId}|${mes}|${chaveAssociacaoPendencia(associacao)}`;
  const prestacoesPorCompetencia=new Map(aba==="resumo"||aba==="pendencias"?relatorios.map(p=>[chavePrestacaoPendencia(p.authUserId,p.competencia,p.associacao),p.id]):[]);
  const admitidoNaCompetencia=(usuario:typeof usuarios[number],competenciaPendente:string)=>ativoNaCompetencia(usuario,competenciaPendente);
  const pendentesPrestacao=aba==="resumo"||aba==="pendencias"?mesesEncerrados.flatMap(competenciaPendente=>usuarios.filter(u=>admitidoNaCompetencia(u,competenciaPendente)).flatMap(u=>associacoesVinculadas(u).filter(associacao=>!prestacoesPorCompetencia.has(chavePrestacaoPendencia(u.authUserId,competenciaPendente,associacao))).map(associacao=>({...u,associacao,competencia:competenciaPendente})))):[];
  const colaboradorPendencias = aba === "pendencias"
    ? usuarios.find(usuario => String(usuario.id) === params.colaboradorPendencias)
    : undefined;
  const filtroAssociacaoPendencias = aba === "pendencias" ? params.associacaoPendencias : undefined;
  const associacaoPendencias = filtroAssociacaoPendencias && (
    listaAssociacoes.some(item => item.ativo && normalizarNomeAssociacao(item.nome) === filtroAssociacaoPendencias) ||
    usuarios.some(usuario => associacoesVinculadas(usuario).includes(filtroAssociacaoPendencias) &&
      mesesEncerrados.some(mes => admitidoNaCompetencia(usuario, mes)))
  ) ? filtroAssociacaoPendencias : undefined;
  const escopoPendencias = colaboradorPendencias || associacaoPendencias ? {
    associacoes: new Set(
      (colaboradorPendencias ? associacoesVinculadas(colaboradorPendencias) : associacaoPendencias ? [associacaoPendencias] : [])
        .filter(nome => !associacaoPendencias || nome === associacaoPendencias)
        .map(chaveAssociacaoNota),
    ),
    colaboradorId: colaboradorPendencias?.id,
  } : undefined;
  const {pendentes:notasServicoPendentes,arquivosIdentificados:notasPorCompetencia} = aba === "pendencias" ? await (async () => {
    let filtro;
    if (escopoPendencias) {
      if (!escopoPendencias.associacoes.size) return {pendentes:[],arquivosIdentificados:new Map<string,ArquivoNotaServico[]>()};
      // Uma nota pode ter sido enviada em outro mês ou sob uma sigla histórica.
      const nomes = await db.selectDistinct({ associacao: documentosAssociacao.associacao }).from(documentosAssociacao);
      const correspondentes = nomes.filter(item => escopoPendencias.associacoes.has(chaveAssociacaoNota(item.associacao)))
        .map(item => item.associacao);
      if (!correspondentes.length) {
        return avaliarNotasServico(usuarios, [], mesesEncerrados, escopoPendencias);
      }
      filtro = inArray(documentosAssociacao.associacao, correspondentes);
    }
    const documentos = await db.select({
      associacao: documentosAssociacao.associacao,
      competencia: documentosAssociacao.competencia,
      notasFiscaisJson: documentosAssociacao.notasFiscaisJson,
    }).from(documentosAssociacao).where(filtro);
    return avaliarNotasServico(usuarios, documentos, mesesEncerrados, escopoPendencias);
  })() : {pendentes:[],arquivosIdentificados:new Map<string,ArquivoNotaServico[]>()};
  const hoje=new Date().toISOString().slice(0,10);const vencidos=(aba==="resumo"||aba==="planos")?usuarios.filter(u=>ativoNaCompetencia(u,hoje.slice(0,7))&&u.documentoValidade<hoje):[];
  const cargos=aba==="planos"?[...usuarios.reduce((acc,u)=>{const cargoOriginal=(u.cargo||"CARGO NÃO INFORMADO").trim().replace(/\s+/g," ").normalize("NFC");const chave=cargoOriginal.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLocaleUpperCase("pt-BR");const cargo=chave==="TECNICO DE CAMPO"?"TÉCNICO DE CAMPO":cargoOriginal.toLocaleUpperCase("pt-BR");const atual=acc.get(chave);if(atual)atual[1]+=1;else acc.set(chave,[cargo,1]);return acc;},new Map<string,[string,number]>()).values()].sort((a,b)=>a[0].localeCompare(b[0],"pt-BR")):[];
  const entregasParaEditar:Array<{prestacaoId:number;atividadeIndex:number;competencia:string;colaborador:string;municipio:string;data:string;tipo:string;quantidade:number;daAgenda:boolean}>=[];
  const mudasPorMunicipio=new Map<string,{quantidade:number;datas:Set<string>;tipos:Map<string,number>;tiposSemQuantidade:Set<string>;incompletas:number}>();
  for (const registro of atividadesMudasOficiais) {
    const atividade = JSON.parse(registro.atividadeJson) as Record<string, unknown>;
    if (!ehEntregaMudas(atividade) || atividade.executada === false) continue;
    const municipio = String(atividade.municipio || "Não informado").trim() || "Não informado";
    const quantidade = quantidadeEntregue(atividade);
    const tipo = tipoMudaEntregue(atividade);
    const data = String(atividade.data || "").trim();
    const daAgenda = !!atividade.agendaEntregaId;
    entregasParaEditar.push({
      prestacaoId: registro.prestacaoId, atividadeIndex: registro.atividadeIndex, competencia: registro.competencia,
      colaborador: daAgenda ? "AGENDA DE ENTREGAS" : "LANÇAMENTO ADMINISTRATIVO", municipio, data, tipo, quantidade, daAgenda,
    });
    const atual = mudasPorMunicipio.get(municipio) || {
      quantidade: 0, datas: new Set<string>(), tipos: new Map<string, number>(), tiposSemQuantidade: new Set<string>(), incompletas: 0,
    };
    if (data) atual.datas.add(data);
    if (quantidade > 0) {
      atual.quantidade += quantidade;
      atual.tipos.set(tipo, (atual.tipos.get(tipo) || 0) + quantidade);
    } else {
      atual.incompletas++;
      atual.tiposSemQuantidade.add(tipo);
    }
    mudasPorMunicipio.set(municipio, atual);
  }
  const associacoesPorMunicipio=mapaAssociacoesPorMunicipio(aba==="resumo"?listaAssociacoes.filter(a=>a.ativo):[]);
  const resumoMudas=[...mudasPorMunicipio.entries()].map(([municipio,dados])=>({municipio,dados,associacao:associacoesPorMunicipio.get(chaveMunicipio(municipio))||"ASSOCIAÇÃO NÃO IDENTIFICADA"})).sort((a,b)=>a.associacao.localeCompare(b.associacao,"pt-BR")||a.municipio.localeCompare(b.municipio,"pt-BR"));
  const totalMudas=resumoMudas.reduce((total,item)=>total+item.dados.quantidade,0);
  const associacoesAtivas=listaAssociacoes.filter(a=>a.ativo).sort((a,b)=>a.nome.localeCompare(b.nome)).map(a=>a.nome);
  const pendenciasEmail:PendenciaEmail[]=[...pendentesPrestacao.map(u=>({colaboradorId:u.id,associacao:normalizarNomeAssociacao(u.associacao||""),competencia:u.competencia,tipo:"prestacao" as const})),...notasServicoPendentes.map(u=>({colaboradorId:u.id,associacao:normalizarNomeAssociacao(u.associacao||""),competencia:u.competencia,tipo:"nota" as const}))];
  const pendenciasParaEnvio = aba === "pendencias" && admin && params.situacaoPendencias !== "em-dia"
    ? pendenciasEmail.filter(item =>
      (!associacaoPendencias || item.associacao === associacaoPendencias) &&
      (!colaboradorPendencias || item.colaboradorId === colaboradorPendencias.id))
    : [];
  const idsParaEnvio = new Set(pendenciasParaEnvio.map(item => item.colaboradorId));
  const destinatariosEnvio = usuarios.filter(usuario => idsParaEnvio.has(usuario.id));
  const mensagensEnvio = destinatariosEnvio.flatMap(usuario => {
    const email = emailDePendencias(usuario, pendenciasParaEnvio);
    return email ? [{colaboradorId: usuario.id, nome: usuario.nomeCompleto, destinatario: email.destinatario, assunto: email.assunto, html: email.html}] : [];
  });
  const { DB: bancoGmail, GMAIL_CLIENT_ID: idGmail, GMAIL_CLIENT_SECRET: segredoGmail } = gmailConfig;
  const contasEnvio = aba === "pendencias" && admin && bancoGmail && idGmail && segredoGmail
    ? await listarRemetentes(bancoGmail, admin.userId) : [];
  const comprovanteEnvio = admin && segredoGmail && contasEnvio.length && mensagensEnvio.length
    ? await prepararEnvio(admin.userId, mensagensEnvio, segredoGmail) : "";
  const podeRevisarGmail = aba === "pendencias" && !!admin && isAdminEmail(admin.email);
  const idsSemConsultaGmail: number[] = [];
  const cadastroEmailGmail = new Map<string, number>();
  if (podeRevisarGmail) for (const usuario of usuarios) {
    const email = usuario.email.trim().toLowerCase();
    if (email) cadastroEmailGmail.set(email, (cadastroEmailGmail.get(email) ?? 0) + 1);
  }
  const usuariosGmail = new Map(destinatariosEnvio.map(u => [u.id, u]));
  const pendenciasPorMesGmail = new Map<string, Map<number, Map<string, PendenciaRevisao>>>();
  if (podeRevisarGmail) for (const item of pendenciasParaEnvio) {
    const usuario = usuariosGmail.get(item.colaboradorId);
    if (!usuario) continue;
    const email = usuario.email.trim().toLowerCase();
    if (!emailDeConsulta.test(email) || cadastroEmailGmail.get(email) !== 1) {
      if (!idsSemConsultaGmail.includes(usuario.id)) idsSemConsultaGmail.push(usuario.id);
      continue;
    }
    const pessoas = pendenciasPorMesGmail.get(item.competencia) ?? new Map<number, Map<string, PendenciaRevisao>>();
    pendenciasPorMesGmail.set(item.competencia, pessoas);
    const associacoes = pessoas.get(usuario.id) ?? new Map<string, PendenciaRevisao>();
    pessoas.set(usuario.id, associacoes);
    const alvo = associacoes.get(item.associacao) ?? {id: usuario.id, nome: usuario.nomeCompleto, email,
      associacao: item.associacao, vinculos: associacoesVinculadas(usuario), tipos: []};
    if (!alvo.tipos.includes(item.tipo)) alvo.tipos.push(item.tipo);
    associacoes.set(item.associacao, alvo);
  }
  const consultasGmail: {competencia: string; consulta: string}[] = [];
  if (podeRevisarGmail && admin && bancoGmail && idGmail && segredoGmail)
    for (const [competencia, pessoas] of [...pendenciasPorMesGmail].sort(([a], [b]) => a.localeCompare(b))) {
      const alvos = [...pessoas.values()];
      for (let i = 0; i < alvos.length; i += 8) {
        const pendencias = alvos.slice(i, i + 8).flatMap(grupo => [...grupo.values()]);
        consultasGmail.push({competencia, consulta: await prepararConsultaGmail({
          usuario: admin.userId, competencia, associacao: associacaoPendencias ?? "todas", pendencias,
        }, segredoGmail)});
      }
    }
  const colaboradoresEsperados=aba==="pendencias"?mesesEncerrados.flatMap(competenciaPendente=>usuarios.filter(u=>admitidoNaCompetencia(u,competenciaPendente)).flatMap(u=>associacoesVinculadas(u).map(associacao=>({...u,associacao,competencia:competenciaPendente})))):[];
  const associacaoDocumentos=associacoesAtivas.includes(String(params.associacaoDocumentos||""))?String(params.associacaoDocumentos):"";
  const documentosFiltrados=documentosDasAssociacoes.filter(item=>competenciasSelecionadas.includes(item.competencia)&&(!associacaoDocumentos||item.associacao===associacaoDocumentos));
  const resumoDocumentos=[...documentosFiltrados.reduce((mapa,item)=>{const extratos=arquivosAssociacao(item.extratosJson);const notas=arquivosAssociacao(item.notasFiscaisJson);const atual=mapa.get(item.associacao)||{associacao:item.associacao,competencias:new Set<string>(),extratos:[] as ArquivoAssociacao[],notas:[] as ArquivoAssociacao[],atualizadoEm:""};atual.competencias.add(item.competencia);atual.extratos.push(...extratos.filter(a=>!a.key||!atual.extratos.some(e=>e.key===a.key)));atual.notas.push(...notas.map(nota=>({...nota,documentoId:item.id,competenciaEnvio:item.competencia})));if(item.atualizadoEm>atual.atualizadoEm)atual.atualizadoEm=item.atualizadoEm;mapa.set(item.associacao,atual);return mapa;},new Map<string,{associacao:string;competencias:Set<string>;extratos:ArquivoAssociacao[];notas:ArquivoAssociacao[];atualizadoEm:string}>()).values()].sort((a,b)=>a.associacao.localeCompare(b.associacao,"pt-BR"));
  const nomesPrestadores=new Map(usuarios.map(usuario=>[usuario.id,usuario.nomeCompleto]));
  const prestadoresPorAssociacao=new Map<string,{id:number;nomeCompleto:string}[]>();
  if(aba==="documentos-associacoes")for(const usuario of usuarios){
   for(const associacao of associacoesDoColaborador(usuario)){
    const chave=normalizarNomeAssociacao(associacao);
    const prestadores=prestadoresPorAssociacao.get(chave)||[];
    prestadores.push({id:usuario.id,nomeCompleto:usuario.nomeCompleto});
    prestadoresPorAssociacao.set(chave,prestadores);
   }
  }
  const destinosTransferencia=aba==="documentos-associacoes"&&associacaoDocumentos?Object.fromEntries(associacoesAtivas.map(nome=>[
   nome,prestadoresPorAssociacao.get(normalizarNomeAssociacao(nome))||[],
  ])):undefined;
  const categoriasDocumentos = [
    {id:"extratos", grupo:"EXTRATO", rotulo:"EXTRATOS BANCÁRIOS", cor:"bg-blue-50 text-blue-800"},
    {id:"servicos", grupo:"SERVIÇO", rotulo:"NOTAS DE SERVIÇO", cor:"bg-amber-50 text-amber-800"},
    {id:"mudas", grupo:"COMPRA DE MUDAS", rotulo:"NOTAS DE COMPRA DE MUDAS", cor:"bg-emerald-50 text-emerald-800"},
    {id:"outras", grupo:"OUTRAS NOTAS / NÃO IDENTIFICADAS", rotulo:"OUTRAS NOTAS / NÃO IDENTIFICADAS", cor:"bg-slate-100 text-slate-700"},
  ] as const;
  const categoriaDocumento=associacaoDocumentos?categoriasDocumentos.find(categoria=>categoria.id===params.tipoDocumento):undefined;
  const gruposVisiveis=categoriaDocumento?[categoriaDocumento.grupo]:gruposDocumentos;
  const arquivosDoGrupo=(item:typeof resumoDocumentos[number],grupo:string)=>
    grupo==="EXTRATO"?item.extratos:item.notas.filter(arquivo=>grupoNota(arquivo)===grupo);
  const tamanhoPaginaDocumentos=20;
  const primeiroResumo=resumoDocumentos[0];
  const quantidadeFiltrada=primeiroResumo?gruposVisiveis.reduce((total,grupo)=>total+arquivosDoGrupo(primeiroResumo,grupo).length,0):0;
  const totalPaginasDocumentos=Math.max(1,Math.ceil(quantidadeFiltrada/tamanhoPaginaDocumentos));
  const paginaPedida=Number(params.paginaDocumentos);
  const paginaDocumentos=Number.isSafeInteger(paginaPedida)?Math.max(1,Math.min(totalPaginasDocumentos,paginaPedida)):1;
  const hrefDocumentos=(associacao:string,pagina=1,tipo?:string)=>{
    const consulta=new URLSearchParams(queryCompetencias);
    consulta.set("aba","documentos-associacoes");
    consulta.set("associacaoDocumentos",associacao);
    if(tipo)consulta.set("tipoDocumento",tipo);
    if(pagina>1)consulta.set("paginaDocumentos",String(pagina));
    return `/admin?${consulta}#resumo-documentos`;
  };
  const totalDocumentosResumo=resumoDocumentos.reduce((total,item)=>total+item.extratos.length+item.notas.length,0);
  const chaveAssociacaoPercentual=(valor:string)=>{const chave=normalizarNomeAssociacao(valor).normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^A-Z0-9]/gi,"").toUpperCase();return chave==="APROVIPA"?"APPROVIPA":chave;};
  const associacoesDoUsuario=associacoesVinculadas;
  const prestacoesPorVinculo=new Set(aba==="documentos-associacoes"?relatorios.map(item=>`${item.authUserId}|${item.competencia}|${chaveAssociacaoPercentual(item.associacao)}`):[]);
  const pendenciasServicoPercentual=aba==="documentos-associacoes"?listarNotasServicoPendentes(associacaoDocumentos?usuarios.filter(usuario=>associacoesDoUsuario(usuario).some(nome=>chaveAssociacaoPercentual(nome)===chaveAssociacaoPercentual(associacaoDocumentos))):usuarios,documentosDasAssociacoes,mesesEncerrados):[];
  const percentuaisDocumentos=(aba!=="documentos-associacoes"?[]:associacaoDocumentos?[associacaoDocumentos]:associacoesAtivas).map(associacao=>{
    const chave=chaveAssociacaoPercentual(associacao);
    const registros=documentosDasAssociacoes.filter(item=>chaveAssociacaoPercentual(item.associacao)===chave&&competenciasSelecionadas.includes(item.competencia));
    const competenciasComExtrato=new Set(registros.filter(item=>arquivosAssociacao(item.extratosJson).length>0).map(item=>item.competencia));
    const extratosPrevistos=mesesEncerrados.length;const extratosFaltantes=mesesEncerrados.filter(item=>!competenciasComExtrato.has(item)).length;
    const vinculados=usuarios.filter(usuario=>associacoesDoUsuario(usuario).some(nome=>chaveAssociacaoPercentual(nome)===chave));
    const servicosFaltantes=pendenciasServicoPercentual.filter(item=>chaveAssociacaoPercentual(item.associacao)===chave).length;
    const servicosPrevistos=mesesEncerrados.reduce((total,competenciaItem)=>total+vinculados.filter(usuario=>ativoNaCompetencia(usuario,competenciaItem)).length,0);
    const prestacoesPrevistas=servicosPrevistos;
    const prestacoesFaltantes=mesesEncerrados.reduce((total,competenciaItem)=>{
      const ativos=vinculados.filter(usuario=>ativoNaCompetencia(usuario,competenciaItem));
      return total+ativos.filter(usuario=>!prestacoesPorVinculo.has(`${usuario.authUserId}|${competenciaItem}|${chave}`)).length;
    },0);
    const totalPrevisto=extratosPrevistos+servicosPrevistos+prestacoesPrevistas;const totalFaltante=extratosFaltantes+servicosFaltantes+prestacoesFaltantes;
    const percentual=(faltantes:number,previstos:number)=>previstos?Math.round(faltantes/previstos*100):0;
    return {associacao,extratosPrevistos,extratosFaltantes,extratosPercentual:percentual(extratosFaltantes,extratosPrevistos),servicosPrevistos,servicosFaltantes,servicosPercentual:percentual(servicosFaltantes,servicosPrevistos),prestacoesPrevistas,prestacoesFaltantes,prestacoesPercentual:percentual(prestacoesFaltantes,prestacoesPrevistas),totalPrevisto,totalFaltante,totalPercentual:percentual(totalFaltante,totalPrevisto)};
  });
  const competenciasDisponiveis=[...new Set([...competenciasPlanos.map(p=>p.competencia),...competenciasPrestacoes.map(p=>p.competencia),...competenciasDocumentos.map(d=>d.competencia)])].filter(c=>/^\d{4}-\d{2}$/.test(c)).sort().reverse();
  const totalNotasServicoPendentes=aba==="resumo"?listarNotasServicoPendentes(usuarios,notasParaResumo,mesesEncerrados).length:0;
  const indicadores=[
    {rotulo:"Usuários",valor:usuarios.length,Icon:Users},
    {rotulo:"Prestações",valor:aba==="prestacoes"?totalPrestacoesDoPeriodo:relatorios.length,Icon:FileCheck2},
    {rotulo:"Pendências de prestação",valor:pendentesPrestacao.length,Icon:FileClock},
    {rotulo:"Pendências de notas fiscais de serviço",valor:totalNotasServicoPendentes,Icon:FileClock},
    {rotulo:"Docs. vencidos",valor:vencidos.length,Icon:FileClock},
  ];
  return <main className="min-h-screen bg-slate-100 text-slate-900"><header className="bg-[#123b2a] text-white"><div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-4"><div><p className="font-bold">{acessoComunicacao?"Comunicação · Arranjos Produtivos":acessoAderes?"ADERES · Arranjos Produtivos":"Administração · Arranjos Produtivos"}</p><p className="text-sm text-emerald-100">{perfil.email}</p></div><div className="flex flex-wrap justify-end gap-2">{!acessoComunicacao&&<a href="https://guia-culturas-arranjos.arranjosprodutivoses.workers.dev/" target="_blank" rel="noreferrer" className="rounded-lg bg-[#e6b44a] px-4 py-2 text-sm font-black text-[#123b2a]">Guia de Manejo de Culturas</a>}{!acessoComunicacao&&!acessoAderes&&<a href="/portal-associacao" className="rounded-lg border border-white/30 px-4 py-2 text-sm font-bold">Portal das associações</a>}<a href={acessoComunicacao?"/api/auth/logout":"/"} className="rounded-lg border border-white/30 px-4 py-2 text-sm font-bold">Sair do painel</a></div></div></header><div className="mx-auto max-w-7xl px-5 py-7">
    <div className="flex flex-wrap items-end justify-between gap-4"><div><p className="text-sm font-bold uppercase tracking-wider text-emerald-700">{acessoComunicacao?"ÁREA EXCLUSIVA DE COMUNICAÇÃO":acessoAderes?"ÁREA EXCLUSIVA ADERES":"PAINEL ADMINISTRATIVO"}</p><h1 className="mt-1 text-3xl font-black">{titulosAbas[aba].titulo}</h1><p className="mt-2 text-sm font-semibold text-slate-600">{titulosAbas[aba].descricao}</p></div>{!acessoComunicacao&&aba!=="agenda-comunicacao"&&aba!=="oficios-anexos"&&<CompetenciasFiltro situacaoPendencias={aba==="pendencias"?params.situacaoPendencias:undefined} colaboradorPendencias={aba==="pendencias"?params.colaboradorPendencias:undefined} associacaoPendencias={aba==="pendencias"?params.associacaoPendencias:undefined} associacaoDocumentos={aba==="documentos-associacoes"?associacaoDocumentos:undefined} aba={aba} iniciais={competenciasSelecionadas} disponiveis={competenciasDisponiveis}/>}</div>
    <nav className={`mt-6 grid gap-3 rounded-2xl border bg-white p-3 shadow-sm ${acessoComunicacao||acessoAderes?"sm:max-w-fit":"sm:grid-cols-2 xl:grid-cols-5"}`} aria-label="NAVEGAÇÃO DO PAINEL">{menu.map(grupo=><section key={grupo.titulo} className="rounded-xl bg-slate-50 p-2"><p className="px-2 py-1 text-[11px] font-black tracking-wider text-slate-500">{grupo.titulo}</p><div className="mt-1 flex flex-wrap gap-1">{grupo.itens.filter(([id])=>!acessoAderes||abasAderes.has(id)).map(([id,nome])=><a key={id} href={id==="agricultores"?"/admin/agricultores":id==="conferencia-extratos"?"/admin/conferencia-extratos":id==="transparencia"?"/transparencia":id==="agenda-entregas"?"/admin/agenda-entregas":id==="importar-relatorios"?"/admin/importar-relatorios":`/admin?aba=${id}&${queryCompetencias}`} aria-current={aba===id?"page":undefined} className={`flex min-h-10 flex-1 items-center justify-center rounded-lg px-3 py-2 text-center text-xs font-black ${aba===id?"bg-emerald-800 text-white shadow-sm":"bg-white text-slate-700 hover:bg-emerald-50 hover:text-emerald-900"}`}>{nome}</a>)}</div></section>)}</nav>
    {atalhosInternos[aba]&&<NavegacaoInterna itens={atalhosInternos[aba]}/>}
    {aba==="oficios-anexos"&&<OficiosAnexosForm associacoes={associacoesAtivas} competencias={competenciasSelecionadas}/>}
    {aba==="pdfs"&&<div className="mt-6 space-y-6"><PesquisaNotasPdf competencias={competenciasSelecionadas} pesquisa={params.pesquisaNota} tipo={params.tipoNota} nomes={nomesPrestadores}/><ModuloRecolhivel id="pdfs-cadastros" className="scroll-mt-5 rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm sm:p-6" titulo="GERAR PDFs DO SISTEMA" memoria={`modulo-1`}><p className="text-sm font-bold text-emerald-700">CENTRAL DE DOCUMENTOS</p><h2 className="mt-1 text-2xl font-bold">GERAR PDFs DO SISTEMA</h2><p className="mt-2 text-sm text-slate-600">TODAS AS OPÇÕES DE RELATÓRIOS ESTÃO REUNIDAS NESTA ÁREA.</p><div className="mt-5 grid gap-4 lg:grid-cols-3"><article className="rounded-xl border bg-slate-50 p-4"><h3 className="font-bold">CADASTRO DE TODAS AS ASSOCIAÇÕES</h3><p className="mt-1 text-sm text-slate-600">RELATÓRIO CADASTRAL COMPLETO, COM UMA ASSOCIAÇÃO POR PÁGINA.</p><a target="_blank" href="/api/admin/associacoes/pdf?todas=1" className="mt-4 inline-flex h-11 items-center gap-2 rounded-lg bg-emerald-800 px-4 text-sm font-bold text-white"><Download className="h-4 w-4"/>GERAR PDF DE TODAS</a></article><article className="rounded-xl border bg-slate-50 p-4"><h3 className="font-bold">PRESTAÇÕES CONSOLIDADAS</h3><p className="mt-1 text-sm text-slate-600">TODAS AS PRESTAÇÕES DOS COLABORADORES NAS COMPETÊNCIAS SELECIONADAS.</p><a target="_blank" href={`/api/admin/prestacoes/pdf?${queryCompetencias}`} className="mt-4 inline-flex h-11 items-center gap-2 rounded-lg bg-blue-800 px-4 text-sm font-bold text-white"><Download className="h-4 w-4"/>GERAR CONSOLIDADO · {rotuloCompetencias}</a></article><article className="rounded-xl border bg-slate-50 p-4"><h3 className="font-bold">COLABORADORES POR ASSOCIAÇÃO E CARGO</h3><form action="/api/admin/colaboradores/pdf" method="get" target="_blank" className="mt-4 grid gap-2"><input type="hidden" name="agrupado" value="1"/><select aria-label="Associação dos colaboradores" name="associacao" className="h-11 rounded-lg border bg-white px-3"><option value="">TODAS AS ASSOCIAÇÕES</option>{associacoesAtivas.map(nome=><option key={nome} value={nome}>{nome}</option>)}</select><button className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-emerald-800 px-4 py-2 text-sm font-bold text-white"><Download className="h-4 w-4"/>GERAR PDF DOS COLABORADORES</button></form></article><article className="rounded-xl border bg-slate-50 p-4"><h3 className="font-bold">CADASTRO DE AGRICULTORES</h3><p className="mt-1 text-sm text-slate-600">RELAÇÃO DOS AGRICULTORES ORGANIZADA POR ASSOCIAÇÃO E MUNICÍPIO.</p><form action="/api/admin/agricultores/pdf" method="get" target="_blank" className="mt-4 grid gap-2"><select name="associacao" className="h-11 rounded-lg border bg-white px-3"><option value="">TODAS AS ASSOCIAÇÕES</option>{associacoesAtivas.map(nome=><option key={nome} value={nome}>{nome}</option>)}</select><button className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-amber-700 px-4 text-sm font-bold text-white"><Download className="h-4 w-4"/>GERAR PDF DOS AGRICULTORES</button></form></article></div></ModuloRecolhivel><ModuloRecolhivel id="pdfs-aderes" className="scroll-mt-5 rounded-2xl border bg-white p-5 shadow-sm sm:p-6" titulo="PRESTAÇÃO OFICIAL ADERES POR ASSOCIAÇÃO" memoria={`modulo-2`}><h2 className="text-xl font-bold">PRESTAÇÃO OFICIAL ADERES POR ASSOCIAÇÃO</h2><AderesPdfForm associacoes={associacoesAtivas} competenciaInicial={competencia} competenciasDisponiveis={competenciasDisponiveis}/></ModuloRecolhivel><ModuloRecolhivel className="rounded-2xl border bg-white p-5 shadow-sm sm:p-6" titulo="CADASTRO INDIVIDUAL DAS ASSOCIAÇÕES" memoria={`modulo-3`}><h2 className="text-xl font-bold">CADASTRO INDIVIDUAL DAS ASSOCIAÇÕES</h2><div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{listaAssociacoes.filter(a=>a.ativo).sort((a,b)=>a.nome.localeCompare(b.nome)).map(a=><a key={a.id} target="_blank" href={`/api/admin/associacoes/pdf?ids=${a.id}`} className="flex items-center justify-between rounded-xl border p-4 font-bold text-emerald-800 hover:bg-emerald-50"><span>{a.nome}</span><Download className="h-4 w-4"/></a>)}</div></ModuloRecolhivel><div id="pdfs-individuais" className="scroll-mt-5"><ModuloRecolhivel className="rounded-2xl border bg-white p-5 shadow-sm" titulo="PRESTAÇÕES INDIVIDUAIS" memoria={`modulo-4`}><h2 className="text-xl font-bold">PRESTAÇÕES INDIVIDUAIS · {rotuloCompetencias}</h2><form className="mt-4 flex flex-col gap-2 rounded-xl bg-slate-50 p-3 sm:flex-row"><input type="hidden" name="aba" value="pdfs"/>{competenciasSelecionadas.map(valor=><input key={valor} type="hidden" name="competencias" value={valor}/>)}<input name="pesquisaPdf" defaultValue={pesquisaPdf} placeholder="PESQUISAR POR COLABORADOR, E-MAIL, CARGO, ASSOCIAÇÃO OU COMPETÊNCIA" className="h-11 flex-1 rounded-lg border bg-white px-4 text-sm"/><button className="h-11 rounded-lg bg-emerald-800 px-5 text-sm font-black text-white">PESQUISAR</button>{pesquisaPdf&&<a href={`/admin?aba=pdfs&${queryCompetencias}#pdfs-individuais`} className="inline-flex h-11 items-center justify-center rounded-lg border px-4 text-sm font-black">LIMPAR</a>}</form><p className="mt-3 text-sm font-bold text-emerald-800">{relatoriosPdf.length} PRESTAÇÃO(ÕES) ENCONTRADA(S)</p><div className="mt-4 space-y-2">{relatoriosPdf.map(r=>{const u=nomes.get(r.authUserId);const nome=u?.nomeCompleto||"USUÁRIO";return <div key={r.id} className="flex items-center justify-between rounded-xl border p-3 hover:bg-slate-50"><span><strong>{nome}</strong><small className="block font-bold text-emerald-800">COMPETÊNCIA · {r.competencia}</small><small className="block text-slate-500">{r.associacao} · {u?.cargo||"CARGO NÃO INFORMADO"}</small></span><PrestacaoAcoes id={r.id} nome={nome} competencia={r.competencia}/></div>})}{!relatoriosPdf.length&&<p className="rounded-xl bg-slate-50 p-5 text-center text-slate-500">NENHUMA PRESTAÇÃO NAS COMPETÊNCIAS SELECIONADAS.</p>}</div></ModuloRecolhivel></div></div>}
    {aba==="resumo"&&<><section id="indicadores" className="scroll-mt-5 mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{indicadores.map(({rotulo,valor,Icon})=><article key={rotulo} className="rounded-2xl border bg-white p-4 shadow-sm"><Icon className="h-5 w-5 text-emerald-700"/><p className="mt-3 text-3xl font-black">{valor}</p><p className="text-sm font-semibold text-slate-600">{rotulo}</p></article>)}</section>
    <div className="mt-6 flex flex-wrap justify-end gap-3"><a target="_blank" href={`/api/admin/entregas-mudas/comparativo/pdf?${queryCompetencias}`} className="inline-flex h-11 items-center gap-2 rounded-xl bg-amber-700 px-5 text-sm font-bold text-white shadow-sm"><Download className="h-4 w-4"/>PDF COMPARATIVO DE MUDAS</a><PdfMudas consulta="periodo=todas" /><a href={`/admin/entrega-mudas?competencia=${competencia}`} className="inline-flex h-11 items-center gap-2 rounded-xl bg-emerald-800 px-5 text-sm font-bold text-white shadow-sm"><Plus className="h-4 w-4"/>INCLUIR NOVA ENTREGA DE MUDAS</a></div>
    <ModuloRecolhivel id="entregas" className="scroll-mt-5 mt-6 overflow-hidden rounded-2xl border border-emerald-200 bg-white shadow-sm" titulo="Consolidado informado nas prestações de contas" memoria={`modulo-5`}><div className="flex flex-wrap items-center justify-between gap-4 bg-emerald-950 px-5 py-5 text-white"><div><p className="text-sm font-bold uppercase tracking-wider text-emerald-200">Entrega de Mudas · Todas as competências</p><h2 className="mt-1 text-xl font-bold">Consolidado informado nas prestações de contas</h2><p className="mt-2 text-sm text-emerald-100">TODAS AS ENTREGAS CADASTRADAS, INDEPENDENTEMENTE DO ANO E DOS MESES MARCADOS NO FILTRO GERAL.</p></div><div className="rounded-xl bg-white/10 px-5 py-3 text-right"><p className="text-sm text-emerald-100">Total com quantidade informada</p><p className="text-3xl font-black">{totalMudas.toLocaleString("pt-BR")} <span className="text-base font-semibold">mudas</span></p></div></div><div className="overflow-x-auto p-5"><table className="w-full text-left text-sm"><thead><tr className="border-b text-slate-500"><th className="py-2">Associação</th><th>Município</th><th>Data da entrega</th><th>Tipos e quantidades</th><th className="text-right">Total informado</th></tr></thead><tbody>{resumoMudas.map(({municipio,dados,associacao})=><tr key={municipio} className="border-b"><td className="py-3 font-black text-emerald-900">{associacao}</td><td className="py-3 font-bold">{municipio}</td><td className="py-2">{[...dados.datas].sort().length?[...dados.datas].sort().map(data=><span key={data} className="block border-b border-slate-100 py-1 last:border-0">{formatarData(data)}</span>):"DATA NÃO INFORMADA"}</td><td>{[[...dados.tipos.entries()].map(([tipo,quantidade])=>`${tipo}: ${quantidade.toLocaleString("pt-BR")}`),[...dados.tiposSemQuantidade].map(tipo=>`${tipo}: QUANTIDADE NÃO INFORMADA`)].flat().join(" · ")||"TIPO E QUANTIDADE NÃO INFORMADOS"}</td><td className="text-right text-base font-black text-emerald-800">{dados.quantidade>0?dados.quantidade.toLocaleString("pt-BR"):"NÃO INFORMADO"}{dados.incompletas>0&&<small className="block text-xs font-bold text-amber-700">{dados.incompletas} ENTREGA(S) SEM QUANTIDADE</small>}</td></tr>)}{!resumoMudas.length&&<tr><td colSpan={5} className="py-8 text-center text-slate-500">NENHUMA ENTREGA DE MUDAS FOI INFORMADA NO SISTEMA.</td></tr>}</tbody><tfoot>{resumoMudas.length>0&&<tr className="bg-emerald-50"><td colSpan={4} className="px-3 py-3 font-bold">TOTAL GERAL COM QUANTIDADE INFORMADA</td><td className="px-3 py-3 text-right text-lg font-black text-emerald-900">{totalMudas.toLocaleString("pt-BR")}</td></tr>}</tfoot></table></div></ModuloRecolhivel><ModuloRecolhivel id="editar-entregas" className="scroll-mt-5 mt-6 rounded-2xl border bg-white p-5 shadow-sm" titulo="EDITAR ENTREGAS REGISTRADAS" memoria={`modulo-6`}><div><h2 className="text-lg font-black">EDITAR ENTREGAS REGISTRADAS</h2><p className="mt-1 text-sm text-slate-600">TODAS AS COMPETÊNCIAS SÃO EXIBIDAS. ALTERE DATA, MUNICÍPIO, TIPO E QUANTIDADE.</p></div><div className="mt-4 max-h-[34rem] overflow-auto"><table className="w-full text-left text-sm"><thead className="sticky top-0 bg-white"><tr className="border-b text-slate-500"><th className="py-2">Competência</th><th>Colaborador</th><th>Data</th><th>Município</th><th>Tipo</th><th>Quantidade</th><th></th></tr></thead><tbody>{entregasParaEditar.sort((a,b)=>a.data.localeCompare(b.data)||a.municipio.localeCompare(b.municipio)).map(item=><tr key={`${item.prestacaoId}-${item.atividadeIndex}`} className="border-b"><td className="py-3 font-bold text-emerald-800">{item.competencia}</td><td>{item.colaborador}</td><td>{item.data?formatarData(item.data):"NÃO INFORMADA"}</td><td>{item.municipio}</td><td>{item.tipo}</td><td>{item.quantidade>0?item.quantidade.toLocaleString("pt-BR"):"NÃO INFORMADA"}</td><td>{item.daAgenda ? <a href="/admin/agenda-entregas" className="text-xs font-bold text-emerald-800 underline">ABRIR AGENDA</a> : <a href={`/admin/entrega-mudas?editar=${item.prestacaoId}&atividade=${item.atividadeIndex}&${queryCompetencias}`} className="rounded-lg bg-blue-800 px-3 py-2 text-xs font-black text-white">EDITAR</a>}</td></tr>)}</tbody></table></div></ModuloRecolhivel></>}
    {aba==="prestacoes"&&<div className="mt-6 grid gap-6 lg:grid-cols-2"><ModuloRecolhivel className="rounded-2xl border bg-white p-5 shadow-sm lg:col-span-2" titulo="Prestações de contas" memoria={`modulo-7`}><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-bold">Prestações de contas · {rotuloCompetencias}</h2><p className="text-sm text-slate-600">PLANOS E PRESTAÇÕES ORGANIZADOS POR ASSOCIAÇÃO. VISUALIZE O PDF INDIVIDUAL OU BAIXE OS DOCUMENTOS.</p></div><BaixarPdf href={`/api/admin/prestacoes/pdf?${queryCompetencias}`} className="inline-flex items-center gap-2 rounded-lg bg-blue-800 px-4 py-2 text-sm font-bold text-white"><Download className="h-4 w-4"/>{associacaoPrestacoes||colaboradorPrestacoes?"Baixar todas do período em PDF":"Baixar todos em PDF"}</BaixarPdf></div>
    <form action="/admin" method="get" aria-label="Pesquisar prestações" className="mt-4 flex flex-wrap items-end gap-3">
      <input type="hidden" name="aba" value="prestacoes"/>
      {competenciasSelecionadas.map(valor=><input key={valor} type="hidden" name="competencias" value={valor}/>)}
      <label className="grid gap-1 text-sm font-bold">Associação
        <select name="associacaoPrestacoes" defaultValue={associacaoPrestacoes} className="h-10 rounded-lg border bg-white px-3">
          <option value="">Todas as associações</option>
          {opcoesAssociacaoPrestacoes.map(nome=><option key={nome} value={nome}>{nome}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-sm font-bold">Colaborador
        <input name="colaboradorPrestacoes" type="search" defaultValue={colaboradorPrestacoes} placeholder="Nome do colaborador" className="h-10 rounded-lg border bg-white px-3"/>
      </label>
      <button className="h-10 rounded-lg bg-emerald-800 px-4 text-sm font-bold text-white">Pesquisar prestações</button>
      {(associacaoPrestacoes||colaboradorPrestacoes)&&<a href={`/admin?aba=prestacoes&${queryCompetencias}`} className="rounded-lg px-3 py-2 text-sm font-bold text-emerald-800 underline">Limpar filtros</a>}
    </form>
    {totalPrestacoesListadas>0&&<nav aria-label="Paginação de prestações" className="mt-4 flex flex-wrap items-center gap-3 text-sm">
      <span>Exibindo {inicioPrestacoes+1}–{fimPrestacoes} de {totalPrestacoesListadas} prestações</span>
      {paginaPrestacoes>1&&<a href={hrefPrestacoes(paginaPrestacoes-1)} className="rounded-lg border px-3 py-2 font-semibold text-emerald-800">Anterior</a>}
      {totalPaginasPrestacoes>1&&<span>Página {paginaPrestacoes} de {totalPaginasPrestacoes}</span>}
      {paginaPrestacoes<totalPaginasPrestacoes&&<a href={hrefPrestacoes(paginaPrestacoes+1)} className="rounded-lg border px-3 py-2 font-semibold text-emerald-800">Próxima</a>}
    </nav>}
    <div className="mt-4 space-y-4">{prestacoesPorAssociacao.map(grupo=><ModuloRecolhivel key={grupo.associacao} className="rounded-xl border border-emerald-100 p-4" titulo={grupo.associacao} memoria={`associacao-14-${grupo.associacao}`}><div className="flex items-center justify-between gap-3 border-b pb-3"><h3 className="font-black text-emerald-900">{grupo.associacao}</h3><span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-900">{grupo.total} PRESTAÇÃO(ÕES)</span></div><div className="mt-3 overflow-x-auto"><table className="w-full min-w-[900px] table-auto text-left text-sm [&_th]:whitespace-nowrap [&_th]:px-3 [&_td]:px-3 [&_td]:align-top [&_th:last-child]:sticky [&_th:last-child]:right-0 [&_th:last-child]:z-10 [&_th:last-child]:bg-white [&_td:last-child]:sticky [&_td:last-child]:right-0 [&_td:last-child]:bg-white"><thead><tr className="border-b text-slate-500"><th className="py-2">Usuário</th><th>Competência</th><th>Cargo</th><th>Associação</th><th>Atualização</th><th scope="col">PDF</th></tr></thead><tbody>{grupo.registros.map(r=>{const u=nomes.get(r.authUserId);return <tr key={r.id} className="border-b"><td className="py-3 font-semibold">{u?.nomeCompleto||r.authUserId}</td><td className="font-bold text-emerald-800">{r.competencia}</td><td>{u?.cargo||"-"}</td><td>{r.associacao}</td><td>{r.atualizadoEm.slice(0,10)}</td><td><div className="flex flex-wrap gap-x-3 gap-y-1">
      <a href={`/api/prestacao/pdf?id=${r.id}&visualizar=1`} target="_blank" rel="noopener" className="font-bold text-emerald-800 hover:underline">Visualizar</a>
      <a href={`/api/prestacao/pdf?id=${r.id}`} className="font-bold text-blue-800 hover:underline">Baixar PDF</a>
    </div></td></tr>})}</tbody></table></div></ModuloRecolhivel>)}{!totalPrestacoesListadas&&<p className="py-8 text-center text-slate-500">Nenhuma prestação encontrada para os filtros selecionados.</p>}</div></ModuloRecolhivel></div>}
    {aba==="agenda-comunicacao"&&<AgendaComunicacao/>}
    {aba==="imprensa"&&<Imprensa associacoes={listaAssociacoes.filter(item=>item.ativo).map(({nome,razaoSocial,municipiosJson})=>({nome,razaoSocial,municipiosJson}))} entregas={resumoMudas.map(({municipio,dados})=>({municipio,quantidade:dados.quantidade}))} totalMudas={totalMudas}/>}
    {aba==="associacoes"&&<AssociacoesClient itens={listaAssociacoes.filter(a=>a.ativo)} extratosPorAssociacao={Object.fromEntries([...extratosPorAssociacao].map(([nome, arquivos]) => [nome, [...arquivos.values()]]))}/>}
    {aba==="envio-doc-associacao"&&<section id="envio-documentos" className="scroll-mt-5 mt-6"><DocumentosAssociacaoAdmin associacoes={associacoesAtivas}/></section>}
    {aba==="documentos-associacoes"&&<ModuloRecolhivel className="scroll-mt-5 mt-6 rounded-2xl border bg-white p-5 shadow-sm" titulo="DOCUMENTOS DAS ASSOCIAÇÕES" memoria={`modulo-8`}><div className="flex flex-wrap items-start justify-between gap-4"><div><h2 className="text-lg font-bold">DOCUMENTOS DAS ASSOCIAÇÕES · {rotuloCompetencias}</h2><p className="text-sm text-slate-600">EXTRATOS, NOTAS FISCAIS E PRESTAÇÃO OFICIAL PARA A ADERES.</p></div><div className="w-full sm:max-w-3xl"><AderesPdfForm associacoes={associacoesAtivas} competenciaInicial={competencia} competenciasDisponiveis={competenciasDisponiveis} compacto/></div></div><form className="mt-5 flex flex-col gap-2 rounded-xl border bg-slate-50 p-4 sm:flex-row sm:items-end"><input type="hidden" name="aba" value="documentos-associacoes"/>{competenciasSelecionadas.map(valor=><input key={valor} type="hidden" name="competencias" value={valor}/>)}<label className="flex-1 text-sm font-bold">FILTRAR DOCUMENTOS POR ASSOCIAÇÃO<select name="associacaoDocumentos" defaultValue={associacaoDocumentos} className="mt-2 h-11 w-full rounded-lg border bg-white px-3"><option value="">TODAS AS ASSOCIAÇÕES</option>{associacoesAtivas.map(nome=><option key={nome} value={nome}>{nome}</option>)}</select></label><button className="h-11 rounded-lg bg-emerald-800 px-5 font-bold text-white">MOSTRAR DOCUMENTOS</button></form><PercentuaisDocumentos itens={percentuaisDocumentos}/><section id="resumo-documentos" className="scroll-mt-5 mt-5 rounded-2xl border border-emerald-200 bg-emerald-50 p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-sm font-bold text-emerald-800">LEITURA E RESUMO DOS DOCUMENTOS</p><h3 className="mt-1 text-xl font-black">{associacaoDocumentos||"TODAS AS ASSOCIAÇÕES"}</h3><p className="mt-1 text-sm text-slate-600">INFORMAÇÕES IDENTIFICADAS NOS ARQUIVOS DAS COMPETÊNCIAS SELECIONADAS.</p></div><div className="rounded-xl bg-emerald-900 px-5 py-3 text-center text-white"><p className="text-xs font-bold">TOTAL DE ARQUIVOS</p><p className="text-3xl font-black">{totalDocumentosResumo}</p></div></div><div className="mt-5 grid gap-4 lg:grid-cols-2">{resumoDocumentos.map(item=><article key={item.associacao} className="rounded-xl border bg-white p-4 shadow-sm"><div className="flex flex-wrap items-start justify-between gap-2"><div><h4 className="text-lg font-black text-emerald-900">{item.associacao}</h4><p className="mt-1 text-sm"><strong>COMPETÊNCIAS:</strong> {[...item.competencias].sort().join(" · ")}</p></div><p className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-bold">ATUALIZADO EM {formatarData(item.atualizadoEm.slice(0,10))}</p></div><div className="mt-4 grid gap-3 sm:grid-cols-2">{categoriasDocumentos.map(categoria=>{
    const selecionada=categoriaDocumento?.id===categoria.id;
    return <a key={categoria.id} href={hrefDocumentos(item.associacao,1,selecionada?undefined:categoria.id)} aria-current={selecionada?"true":undefined} className={`block rounded-lg p-3 hover:ring-2 hover:ring-emerald-600 focus-visible:outline-2 focus-visible:outline-emerald-700 ${categoria.cor} ${selecionada?"ring-2 ring-emerald-700":""}`}>
      <span className="block text-xs font-bold">{categoria.rotulo}</span>
      <span className="mt-1 block text-2xl font-black text-slate-950">{arquivosDoGrupo(item,categoria.grupo).length}</span>
    </a>;
  })}</div>{associacaoDocumentos ? <div className="mt-4 space-y-2">{categoriaDocumento&&<a className="inline-block text-sm font-bold text-emerald-800 underline" href={hrefDocumentos(item.associacao)}>VER TODAS AS CATEGORIAS</a>}{(()=>{
  if(!quantidadeFiltrada)return <p className="border-t pt-4 text-sm text-slate-600">NENHUM DOCUMENTO NESTA CATEGORIA.</p>;
  const inicio=(paginaDocumentos-1)*tamanhoPaginaDocumentos;
  const arquivosPagina=gruposVisiveis.flatMap(grupo=>{
    const arquivos=arquivosDoGrupo(item,grupo);
    return arquivos.map(arquivo=>({grupo,arquivo}));
  }).slice(inicio,inicio+tamanhoPaginaDocumentos);
  return gruposVisiveis.map(grupo=>{
    const arquivos=arquivosPagina.filter(item=>item.grupo===grupo).map(item=>item.arquivo);
    if(!arquivos.length)return null;
    return <section key={grupo} className="space-y-2 border-t pt-4"><h5 className="text-sm font-black text-emerald-900">{grupo==="EXTRATO"?"EXTRATOS BANCÁRIOS":grupo==="SERVIÇO"?"NOTAS DE SERVIÇO":grupo==="COMPRA DE MUDAS"?"NOTAS DE COMPRA DE MUDAS":grupo} ({arquivos.length})</h5>{arquivos.map((arquivo,indice)=><div key={`${paginaDocumentos}-${arquivo.key||arquivo.nome}-${indice}`} className="rounded-lg border px-3 py-2"><div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs font-black text-emerald-800">{grupo==="EXTRATO"?rotuloArquivo(arquivo.nome||""):grupo==="SERVIÇO"?"NOTA DE SERVIÇO":grupo==="COMPRA DE MUDAS"?"NOTA DE COMPRA DE MUDAS":rotuloArquivo(arquivo.nome||"")}</span><span className="text-xs font-bold text-slate-500">{arquivo.tipo?.includes("pdf")?"PDF":arquivo.tipo?.includes("image")?"IMAGEM":grupo}</span></div><p className="mt-1 break-all text-sm font-semibold">{arquivo.nome||"ARQUIVO SEM NOME"}</p>{grupo==="EXTRATO"&&arquivo.competenciaInicio&&arquivo.competenciaFim&&<p className="mt-2 text-xs font-bold text-emerald-800">COMPETÊNCIAS: {arquivo.competenciaInicio.slice(5)}/{arquivo.competenciaInicio.slice(0,4)} ATÉ {arquivo.competenciaFim.slice(5)}/{arquivo.competenciaFim.slice(0,4)}</p>}{grupo!=="EXTRATO"&&<div className="mt-3 grid gap-2 rounded-lg bg-amber-50 p-3 text-sm sm:grid-cols-2"><p className="sm:col-span-2"><strong>PRESTADOR:</strong> {arquivo.prestador||"AGUARDANDO LEITURA DO CONTEÚDO"} · {arquivo.cnpjPrestador||""}</p><p className="sm:col-span-2"><strong>COMPETÊNCIA DO CONTEÚDO:</strong> {arquivo.competencia||"NÃO IDENTIFICADA"}{arquivo.aviso&&<span className="block font-bold text-amber-900">{arquivo.aviso}</span>}</p><p className="sm:col-span-2"><strong>NÚMERO DA NOTA:</strong> {arquivo.numeroNota||"NÃO INFORMADO"}</p><p className="sm:col-span-2"><strong>DESCRIÇÃO:</strong> {arquivo.descricao||"AGUARDANDO LEITURA"}</p><p><strong>QUANTIDADE:</strong> {formatarQuantidade(arquivo.quantidade,grupo!=="COMPRA DE MUDAS")}</p><p><strong>VALOR:</strong> {formatarValor(arquivo.valor)}</p><p><strong>DATA DE EMISSÃO:</strong> {arquivo.dataEmissao?formatarData(arquivo.dataEmissao):"NÃO INFORMADA"}</p></div>}{arquivo.key&&<a href={`/api/admin/documentos-associacao/arquivo?key=${encodeURIComponent(arquivo.key)}`} target="_blank" className="mt-2 inline-block text-xs font-black text-emerald-800 underline">VISUALIZAR DOCUMENTO</a>}{grupo!=="EXTRATO"&&arquivo.key&&<>{arquivo.vinculoPrestacao&&<p className="mt-2 text-xs font-bold text-emerald-900">VÍNCULO NA PRESTAÇÃO DE CONTAS: {nomesPrestadores.get(arquivo.vinculoPrestacao.colaboradorId)||"COLABORADOR NÃO ENCONTRADO"} · {arquivo.vinculoPrestacao.competencia}</p>}<ClassificarNota arquivoKey={arquivo.key} nomeArquivo={arquivo.nome} documentoId={admin?arquivo.documentoId:undefined} categoria={arquivo.categoriaNota} vinculo={arquivo.vinculoPrestacao} competenciaInicial={arquivo.competenciaEnvio} origem={item.associacao} compraMudas={grupo==="COMPRA DE MUDAS"} destinos={grupo==="SERVIÇO"||grupo==="COMPRA DE MUDAS"?destinosTransferencia:undefined} prestadores={grupo==="SERVIÇO"||arquivo.vinculoPrestacao?prestadoresPorAssociacao.get(normalizarNomeAssociacao(item.associacao))||[]:undefined}/></>}</div>)}</section>});
  })()}{totalPaginasDocumentos>1&&<nav aria-label="Páginas dos documentos" className="flex flex-wrap items-center gap-3 border-t pt-3 text-sm font-bold">
    {paginaDocumentos>1&&<a className="rounded-lg border px-3 py-2" href={hrefDocumentos(item.associacao,paginaDocumentos-1,categoriaDocumento?.id)}>ANTERIOR</a>}
    <span>PÁGINA {paginaDocumentos} DE {totalPaginasDocumentos}</span>
    {paginaDocumentos<totalPaginasDocumentos&&<a className="rounded-lg border px-3 py-2" href={hrefDocumentos(item.associacao,paginaDocumentos+1,categoriaDocumento?.id)}>PRÓXIMA</a>}
  </nav>}</div> : <a href={hrefDocumentos(item.associacao)} className="mt-4 inline-block rounded-lg border border-emerald-700 px-3 py-2 text-sm font-bold text-emerald-800">VER DOCUMENTOS DE {item.associacao}</a>}</article>)}{!resumoDocumentos.length&&<p className="rounded-xl bg-white p-6 text-center text-slate-500 lg:col-span-2">NENHUM DOCUMENTO RECEBIDO PARA O FILTRO SELECIONADO.</p>}</div></section><div id="lista-documentos" className="scroll-mt-5 mt-4 overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b text-slate-500"><th className="py-2">ASSOCIAÇÃO</th><th>COMPETÊNCIA</th><th>EXTRATOS</th><th>NOTAS FISCAIS</th><th>ATUALIZAÇÃO</th><th>PRESTAÇÃO ADERES</th></tr></thead><tbody>{documentosFiltrados.map(item=>{const extratos=arquivosAssociacao(item.extratosJson);const notas=arquivosAssociacao(item.notasFiscaisJson);return <tr key={item.id} className="border-b"><td className="py-3 font-bold">{item.associacao}</td><td className="font-bold text-emerald-800">{item.competencia}</td><td>{extratos.length}</td><td>{notas.length}</td><td>{formatarData(item.atualizadoEm.slice(0,10))}</td><td><a target="_blank" href={`/api/admin/prestacao-associacao/pdf?competencia=${item.competencia}&associacao=${encodeURIComponent(item.associacao)}`} className="font-bold text-emerald-800">GERAR PDF</a></td></tr>})}{!documentosFiltrados.length&&<tr><td colSpan={6} className="py-8 text-center text-slate-500">NENHUM DOCUMENTO RECEBIDO PARA O FILTRO SELECIONADO.</td></tr>}</tbody></table></div></ModuloRecolhivel>}
    {aba==="planos"&&<div className="mt-6 grid gap-6 lg:grid-cols-2"><ModuloRecolhivel id="lista-planos" className="scroll-mt-5 rounded-2xl border bg-white p-5 shadow-sm lg:col-span-2" titulo="Planos de trabalho" memoria={`modulo-9`}><h2 className="text-lg font-bold">Planos de trabalho · {rotuloCompetencias}</h2><div className="mt-4 grid gap-4 lg:grid-cols-2">{planosPorAssociacao.map(grupo=><ModuloRecolhivel key={grupo.associacao} className="rounded-xl border border-emerald-100 bg-white p-4" titulo={grupo.associacao} memoria={`associacao-15-${grupo.associacao}`}><div className="mb-3 flex items-center justify-between gap-3 border-b pb-3"><h3 className="font-black text-emerald-900">{grupo.associacao}</h3><span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-900">{grupo.registros.length} PLANO(S)</span></div><div className="space-y-2">{grupo.registros.map(p=>{const u=nomes.get(p.authUserId);return <div key={p.id} className="flex items-center justify-between rounded-lg border p-3"><div><p className="font-semibold">{u?.nomeCompleto||p.authUserId}</p><p className="text-sm font-bold text-emerald-800">COMPETÊNCIA · {p.competencia}</p><p className="text-sm text-slate-500">{u?.cargo} · {p.associacao}</p></div><a href={`/api/plano/pdf?admin_id=${p.id}`} className="font-bold text-blue-800">PDF</a></div>})}</div></ModuloRecolhivel>)}{!planos.length&&<p className="py-6 text-center text-slate-500 lg:col-span-2">Nenhum plano nas competências selecionadas.</p>}</div></ModuloRecolhivel><ModuloRecolhivel id="resumo-equipe" className="scroll-mt-5 rounded-2xl border bg-white p-5 shadow-sm" titulo="Usuários por cargo" memoria={`modulo-10`}><h2 className="text-lg font-bold">Usuários por cargo</h2><div className="mt-3 grid gap-2 sm:grid-cols-2">{cargos.map(([cargo,total])=><div key={cargo} className="flex justify-between rounded-lg bg-slate-50 px-3 py-2"><span>{cargo}</span><strong>{total}</strong></div>)}</div><h3 className="mt-6 font-bold text-amber-800">Documentos vencidos</h3><div className="mt-2 space-y-1 text-sm">{vencidos.map(u=><p key={u.id}>{u.nomeCompleto} · {u.documentoValidade}</p>)}{!vencidos.length&&<p className="text-slate-500">Nenhum documento vencido.</p>}</div></ModuloRecolhivel></div>}
    {aba==="usuarios"&&<ModuloRecolhivel className="mt-6 rounded-2xl border bg-white p-4 shadow-sm sm:p-5" titulo="Cadastro de usuários por cargo" memoria={`modulo-11`}><h2 className="text-lg font-bold">Cadastro de usuários por cargo</h2><p className="text-sm text-slate-600">Relação completa dos colaboradores cadastrados.</p><form className="mt-4 flex flex-col gap-2 rounded-xl bg-slate-50 p-3 sm:flex-row"><input type="hidden" name="aba" value="usuarios"/>{competenciasSelecionadas.map(valor=><input key={valor} type="hidden" name="competencias" value={valor}/>)}<input name="pesquisa" defaultValue={pesquisa} placeholder="PESQUISAR POR NOME, E-MAIL, CARGO, ASSOCIAÇÃO, MUNICÍPIO OU DOCUMENTO" className="h-11 flex-1 rounded-lg border bg-white px-4 text-sm"/><button className="h-11 rounded-lg bg-emerald-800 px-5 text-sm font-black text-white">PESQUISAR</button>{pesquisa&&<a href={`/admin?aba=usuarios&${queryCompetencias}`} className="inline-flex h-11 items-center justify-center rounded-lg border px-4 text-sm font-black text-slate-700">LIMPAR</a>}</form><div className="mt-3 flex flex-wrap items-center justify-between gap-3"><p className="text-sm font-bold text-emerald-800">{usuariosFiltrados.length} COLABORADOR(ES) ENCONTRADO(S)</p><div className="flex flex-wrap gap-2"><a href={`/api/admin/colaboradores/pdf?simplificado=1&pesquisa=${encodeURIComponent(pesquisa)}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-emerald-800 px-4 py-2 text-sm font-black text-emerald-900"><Printer className="h-4 w-4"/>IMPRIMIR CADASTRO SIMPLIFICADO</a><a href={`/api/admin/colaboradores/pdf?basico=1&pesquisa=${encodeURIComponent(pesquisa)}`} target="_blank" rel="noopener noreferrer" className="inline-flex h-11 items-center gap-2 rounded-lg bg-emerald-800 px-4 text-sm font-black text-white"><Printer className="h-4 w-4"/>IMPRIMIR CADASTROS</a></div></div><div className="mt-4 max-w-full overflow-x-auto"><table className="w-max min-w-full table-auto text-left text-sm [&_th]:whitespace-nowrap [&_th]:px-4 [&_th]:py-3 [&_td]:whitespace-nowrap [&_td]:px-4 [&_td]:py-3 [&_td]:align-middle [&_th:last-child]:sticky [&_th:last-child]:right-0 [&_th:last-child]:z-10 [&_th:last-child]:bg-white [&_td:last-child]:sticky [&_td:last-child]:right-0 [&_td:last-child]:bg-white"><thead><tr className="border-b text-slate-500"><th className="py-2">Nome</th><th>E-mail</th><th>Cargo</th><th>Associações</th><th>Municípios atendidos</th><th>MEI/CNPJ</th><th>Nome empresarial</th><th>CFTA/CREA</th><th>Data de admissão</th><th>Data de saída</th><th>Validade do documento</th><th>Ações</th></tr></thead><tbody>{[...usuariosFiltrados].sort((a,b)=>a.cargo.localeCompare(b.cargo)||a.nomeCompleto.localeCompare(b.nomeCompleto)).map(u=>{let municipios:string[]=[];let associacoesUsuario:string[]=[];try{municipios=JSON.parse(u.municipiosAtendidosJson||"[]");}catch{}try{associacoesUsuario=JSON.parse(u.associacoesJson||"[]");}catch{}if(!associacoesUsuario.length&&u.associacao)associacoesUsuario=[u.associacao];return <tr key={u.id} className="border-b"><td className="py-3 font-semibold">{u.nomeCompleto}</td><td>{u.email}</td><td>{u.cargo}</td><td>{associacoesUsuario.join(", ")||"-"}</td><td>{municipios.join(", ")||"-"}</td><td>{u.mei||"-"}</td><td>{u.nomeEmpresarial||"-"}</td><td>{u.cftaCrea||"-"}</td><td className="font-bold text-emerald-800">{formatarData(u.dataAdmissao||"2026-03-17")}</td><td>{u.dataSaida?formatarData(u.dataSaida):"-"}</td><td className={u.documentoValidade<hoje?"font-bold text-red-700":""}>{u.documentoValidade}</td><td><ColaboradorAcoes item={{id:u.id,nomeCompleto:u.nomeCompleto,email:u.email,cargo:u.cargo,associacoes:associacoesUsuario,municipios,mei:u.mei||"",nomeEmpresarial:u.nomeEmpresarial||"",cftaCrea:u.cftaCrea||"",documentoValidade:u.documentoValidade,dataSaida:u.dataSaida||"",dataAdmissao:u.dataAdmissao||"2026-03-17"}}/></td></tr>})}{!usuariosFiltrados.length&&<tr><td colSpan={12} className="py-8 text-center font-bold text-slate-500">NENHUM COLABORADOR ENCONTRADO.</td></tr>}</tbody></table></div></ModuloRecolhivel>}
    {aba==="acessos"&&<><UsuariosAcesso usuarios={acessosDetalhados} associacoes={listaAssociacoes.filter(a=>a.ativo).map(a=>a.nome)} podeEditarSenhas={isAdminEmail(perfil.email)}/><div id="criar-administrador" className="scroll-mt-5"><SenhaAdmin associacoes={listaAssociacoes.filter(a=>a.ativo).map(a=>a.nome)}/></div></>}
    {admin&&aba==="horas"&&<ContadorHoras usuarios={usuarios} meses={mesesEncerrados}/>}
    {aba==="pendencias"&&<div className="mt-6 space-y-3">{podeRevisarGmail ? <RevisaoGmailPendencias key={queryCompetencias + (associacaoPendencias || "") + (colaboradorPendencias?.id || "")}
      contas={contasEnvio} comprovante={comprovanteEnvio}
      destinatarios={mensagensEnvio.map(({nome,destinatario,colaboradorId})=>({nome,destinatario,colaboradorId}))}
      semEmail={destinatariosEnvio.length-mensagensEnvio.length} consultas={consultasGmail}
      associacao={associacaoPendencias} competencias={mesesEncerrados} idsSemConsulta={idsSemConsultaGmail}
      configurado={!!(bancoGmail && idGmail && segredoGmail)}/>
      : admin && <EnviarPendencias key={comprovanteEnvio} contas={contasEnvio} comprovante={comprovanteEnvio}
      destinatarios={mensagensEnvio.map(({nome,destinatario})=>({nome,destinatario}))}
      semEmail={destinatariosEnvio.length-mensagensEnvio.length}/>}<PendentesUnificados prestacoesPendentes={pendentesPrestacao} notasPendentes={notasServicoPendentes} esperados={colaboradoresEsperados} associacoes={associacoesAtivas} associacaoSelecionada={params.associacaoPendencias} colaboradorSelecionado={params.colaboradorPendencias} situacaoSelecionada={params.situacaoPendencias} cadastroColaboradores={usuarios} pendenciasEmail={pendenciasEmail} queryCompetencias={queryCompetencias}
      obterPrestacaoId={(u,mes)=>prestacoesPorCompetencia.get(chavePrestacaoPendencia(u.authUserId,mes,u.associacao))}
      notasPorCompetencia={notasPorCompetencia}
    /></div>}
  </div></main>;
}

function NavegacaoInterna({itens}:{itens:Array<[string,string,string]>}){
  return <aside className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-3"><p className="px-1 text-xs font-black tracking-wider text-emerald-900">NESTE MÓDULO</p><div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{itens.map(([href,titulo,descricao])=><a key={href} href={href} className="rounded-xl border border-emerald-100 bg-white px-4 py-3 hover:border-emerald-500 hover:shadow-sm"><strong className="block text-sm text-emerald-900">{titulo}</strong><span className="mt-1 block text-xs text-slate-500">{descricao}</span></a>)}</div></aside>;
}

type PercentualDocumento={associacao:string;extratosPrevistos:number;extratosFaltantes:number;extratosPercentual:number;servicosPrevistos:number;servicosFaltantes:number;servicosPercentual:number;prestacoesPrevistas:number;prestacoesFaltantes:number;prestacoesPercentual:number;totalPrevisto:number;totalFaltante:number;totalPercentual:number};
function PercentuaisDocumentos({itens}:{itens:PercentualDocumento[]}){
  const percentualFaltante=(valor:number)=><>{valor}% <span className="text-[10px] font-black">FALTANTE</span></>;
  return <ModuloRecolhivel className="mt-5 rounded-2xl border border-red-200 bg-red-50 p-5" titulo="PERCENTUAIS DE DOCUMENTOS FALTANTES" memoria="percentuais-documentos-faltantes"><div><p className="text-sm font-bold text-red-800">PERCENTUAIS DE DOCUMENTOS FALTANTES</p><h3 className="mt-1 text-xl font-black">PENDÊNCIAS POR ASSOCIAÇÃO</h3><p className="mt-1 text-sm text-slate-600">OS PERCENTUAIS ABAIXO REPRESENTAM DOCUMENTOS FALTANTES. CÁLCULO NAS COMPETÊNCIAS SELECIONADAS: 1 EXTRATO BANCÁRIO POR ASSOCIAÇÃO E 1 NOTA FISCAL DE SERVIÇO E 1 PRESTAÇÃO DE CONTAS POR COLABORADOR ATIVO.</p></div><div className="mt-4 overflow-x-auto"><table className="w-full min-w-[980px] text-left text-sm"><thead><tr className="border-b border-red-200 text-red-900"><th className="py-3 pr-4">ASSOCIAÇÃO</th><th className="px-3">EXTRATO BANCÁRIO · FALTANTE</th><th className="px-3">NOTA FISCAL DE SERVIÇO · FALTANTE</th><th className="px-3">PRESTAÇÃO DE CONTAS · FALTANTE</th><th className="px-3">TOTAL FALTANTE</th></tr></thead><tbody>{itens.map(item=><tr key={item.associacao} className="border-b border-red-100 bg-white"><td className="py-4 pr-4 font-black text-emerald-950">{item.associacao}</td><td className="px-3"><strong className={item.extratosPercentual?"text-red-800":"text-emerald-800"}>{percentualFaltante(item.extratosPercentual)}</strong><small className="ml-2 text-slate-500">{item.extratosFaltantes} DE {item.extratosPrevistos}</small></td><td className="px-3"><strong className={item.servicosPercentual?"text-red-800":"text-emerald-800"}>{percentualFaltante(item.servicosPercentual)}</strong><small className="ml-2 text-slate-500">{item.servicosFaltantes} DE {item.servicosPrevistos}</small></td><td className="px-3"><strong className={item.prestacoesPercentual?"text-red-800":"text-emerald-800"}>{percentualFaltante(item.prestacoesPercentual)}</strong><small className="ml-2 text-slate-500">{item.prestacoesFaltantes} DE {item.prestacoesPrevistas}</small></td><td className="px-3"><span className={`inline-flex rounded-full px-3 py-1 font-black ${item.totalPercentual?"bg-red-100 text-red-900":"bg-emerald-100 text-emerald-900"}`}>{percentualFaltante(item.totalPercentual)}</span><small className="ml-2 text-slate-500">{item.totalFaltante} DE {item.totalPrevisto}</small></td></tr>)}</tbody></table></div><p className="mt-3 text-xs font-semibold text-slate-600">REGRA: POR MÊS, 1 EXTRATO POR ASSOCIAÇÃO E 1 NOTA DE SERVIÇO E 1 PRESTAÇÃO DE CONTAS POR COLABORADOR ATIVO. DOCUMENTOS DUPLICADOS NÃO ALTERAM O PREVISTO. NOTAS DE COMPRA DE MUDAS NÃO ENTRAM NO PERCENTUAL.</p></ModuloRecolhivel>;
}

type SituacaoColaborador={id:number;nomeCompleto:string;cargo:string;associacao:string|null;email:string;competencia:string};
type ColaboradorEsperado = SituacaoColaborador & {authUserId:string};
type LinkDocumentoPendencia = {href:string;nome:string};

function CompetenciaDocumento({mes,falta,documentos,descricao}:{mes:string;falta:boolean;documentos:LinkDocumentoPendencia[];descricao:string}){
 const classe=`rounded-md px-2 py-1 text-xs font-bold ${falta?"bg-red-100 text-red-950":"bg-emerald-100 text-emerald-900"}`;
 const texto=`${mes} · ${falta?"PENDENTE":"EM DIA"}`;
 if(falta || !documentos.length){
  return <span className={classe} title={falta?undefined:"Sem arquivo identificado para este vínculo"}>{texto}</span>;
 }
 if(documentos.length===1){
  return <a href={documentos[0].href} target="_blank" rel="noopener noreferrer" className={`${classe} underline underline-offset-2 hover:bg-emerald-200 focus-visible:outline-2 focus-visible:outline-offset-2`}
    aria-label={`Abrir ${descricao}, ${mes}, em nova aba`} title={documentos[0].nome}>{texto}</a>;
 }
 return <details className="max-w-full">
  <summary className={`${classe} cursor-pointer underline underline-offset-2 hover:bg-emerald-200 focus-visible:outline-2 focus-visible:outline-offset-2`} aria-label={`Ver ${documentos.length} arquivos de ${descricao}, ${mes}`}>
   {texto} ({documentos.length})
  </summary>
  <ul className="mt-1 space-y-1 rounded-md border border-emerald-200 bg-white p-2">
   {documentos.map(documento=><li key={documento.href}>
    <a href={documento.href} target="_blank" rel="noopener noreferrer" className="block break-all text-xs font-bold text-emerald-900 underline hover:text-emerald-700">{documento.nome}</a>
   </li>)}
  </ul>
 </details>;
}

function PendentesUnificados({prestacoesPendentes,notasPendentes,esperados,associacoes,associacaoSelecionada,colaboradorSelecionado,situacaoSelecionada,cadastroColaboradores,pendenciasEmail,queryCompetencias,obterPrestacaoId,notasPorCompetencia}:{prestacoesPendentes:SituacaoColaborador[];notasPendentes:SituacaoColaborador[];esperados:ColaboradorEsperado[];associacoes:string[];associacaoSelecionada?:string;colaboradorSelecionado?:string;situacaoSelecionada?:string;cadastroColaboradores:Array<Pick<SituacaoColaborador,"id"|"nomeCompleto"|"email"> & {municipiosAtendidosJson:string|null}>;pendenciasEmail:PendenciaEmail[];queryCompetencias:string;obterPrestacaoId:(u:ColaboradorEsperado,mes:string)=>number|undefined;notasPorCompetencia:ReadonlyMap<string,ArquivoNotaServico[]>}){
 const comparar=new Intl.Collator("pt-BR").compare;
 const chave=(u:SituacaoColaborador)=>`${normalizarNomeAssociacao(u.associacao)}|${u.id}`;
 const faltantesPrestacao=new Set(prestacoesPendentes.map(u=>`${chave(u)}|${u.competencia}`));
 const faltantesNotas=new Set(notasPendentes.map(u=>`${chave(u)}|${u.competencia}`));
 const grupos=new Map<string,ColaboradorEsperado&{competencias:Set<string>}>();
 for(const u of esperados){const k=chave(u);const atual=grupos.get(k);if(atual)atual.competencias.add(u.competencia);else grupos.set(k,{...u,associacao:normalizarNomeAssociacao(u.associacao),competencias:new Set([u.competencia])});}
 const listaCompleta=[...grupos.values()].sort((a,b)=>comparar(a.associacao||"",b.associacao||"")||comparar(a.nomeCompleto,b.nomeCompleto));
 const nomesAssociacoes=[...new Set([...associacoes.map(normalizarNomeAssociacao),...listaCompleta.map(u=>u.associacao||"")])].sort(comparar);
 const filtro=nomesAssociacoes.find(nome=>nome===associacaoSelecionada)||"";
 const municipiosPorColaborador=new Map(cadastroColaboradores.map(u=>{
  let municipios:unknown;
  try{municipios=JSON.parse(u.municipiosAtendidosJson||"[]");}catch{municipios=[];}
  const nomes=Array.isArray(municipios)?municipios.flatMap(item=>typeof item==="string"&&item.trim()?[item.trim()]:[]):[];
  return [u.id,[...new Set(nomes)].join(", ")] as const;
 }));
 const opcoesColaboradores=[...cadastroColaboradores].sort((a,b)=>comparar(a.nomeCompleto,b.nomeCompleto)||comparar(a.email,b.email));
 const filtroColaborador=opcoesColaboradores.find(u=>String(u.id)===colaboradorSelecionado);
 const situacao=situacaoSelecionada==="em-dia"||situacaoSelecionada==="pendentes"?situacaoSelecionada:"todos";
 const vinculos=listaCompleta
  .filter(u=>(!filtro||u.associacao===filtro)&&(!filtroColaborador||u.id===filtroColaborador.id))
  .map(u=>{
   const documentosPendentes=[...u.competencias].reduce((total,mes)=>{
    const chaveMes=`${chave(u)}|${mes}`;
    return total+Number(faltantesPrestacao.has(chaveMes))+Number(faltantesNotas.has(chaveMes));
   },0);
   return {...u,documentosPendentes};
  });
 const lista=situacao==="todos"?vinculos:vinculos.filter(u=>situacao==="pendentes"?u.documentosPendentes>0:u.documentosPendentes===0);
 const associacoesExibidas=situacao!=="todos"||filtroColaborador
  ?[...new Set(lista.map(u=>u.associacao||""))]
  :filtro?[filtro]:nomesAssociacoes;
 const pendenciasPorAssociacao=new Map<string,number>();
 for(const u of vinculos){
  const nome=u.associacao||"";
  pendenciasPorAssociacao.set(nome,(pendenciasPorAssociacao.get(nome)||0)+u.documentosPendentes);
 }
 const parametrosPdf=new URLSearchParams(queryCompetencias);
 if(filtro)parametrosPdf.set("associacao",filtro);
 if(filtroColaborador)parametrosPdf.set("colaborador",String(filtroColaborador.id));
 const totalPendentes=lista.filter(u=>u.documentosPendentes>0).length;
 return <ModuloRecolhivel id="pendencias-documentais" className="scroll-mt-5 rounded-2xl border border-amber-200 bg-amber-50 p-5" titulo="PRESTAÇÃO DE CONTAS E NOTAS FISCAIS" memoria="pendencias-documentais-unificadas">
  <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-bold text-slate-950">PRESTAÇÃO DE CONTAS E NOTAS FISCAIS</h2><p className="mt-1 text-sm text-slate-700">{totalPendentes} VÍNCULO(S) COM PENDÊNCIA · {lista.length-totalPendentes} VÍNCULO(S) EM DIA.</p><p className="mt-1 text-xs text-slate-600">VERDE: EM DIA. VERMELHO: DOCUMENTO PENDENTE NAS COMPETÊNCIAS SELECIONADAS.</p></div><div className="flex flex-wrap gap-2">{[{tipo:"prestacao",titulo:"PDF DE PRESTAÇÕES PENDENTES"},{tipo:"notas-servico",titulo:"PDF DE NOTAS PENDENTES"}].map(pdf=><BaixarPdf key={pdf.tipo} href={`/api/admin/pendencias/pdf?tipo=${pdf.tipo}&${parametrosPdf}`} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-emerald-800 px-4 py-2 text-xs font-bold text-white"><Download className="h-4 w-4"/>{pdf.titulo}</BaixarPdf>)}</div></div>
  <form className="mt-4 flex flex-wrap items-end gap-3">
   <input type="hidden" name="aba" value="pendencias"/>
   {new URLSearchParams(queryCompetencias).getAll("competencias").map(mes=><input key={mes} type="hidden" name="competencias" value={mes}/>)}
   <label className="text-sm font-bold">FILTRAR PENDÊNCIAS POR ASSOCIAÇÃO
    <select name="associacaoPendencias" defaultValue={filtro} className="mt-1 block h-11 w-full rounded-lg border bg-white px-3">
     <option value="">TODAS AS ASSOCIAÇÕES</option>
     {nomesAssociacoes.map(nome=><option key={nome} value={nome}>{nome}</option>)}
    </select>
   </label>
   <label className="text-sm font-bold">FILTRAR PENDÊNCIAS POR COLABORADOR
    <select name="colaboradorPendencias" defaultValue={filtroColaborador?.id ?? ""} className="mt-1 block h-11 w-full rounded-lg border bg-white px-3">
     <option value="">TODOS OS COLABORADORES</option>
     {opcoesColaboradores.map((u,i)=>{
      const repetido=[opcoesColaboradores[i-1],opcoesColaboradores[i+1]].some(outro=>outro&&comparar(outro.nomeCompleto,u.nomeCompleto)===0);
      return <option key={u.id} value={u.id}>{u.nomeCompleto}{repetido?` · ${u.email}`:""}</option>;
     })}
    </select>
   </label>
   <button className="h-11 rounded-lg bg-emerald-700 px-5 text-sm font-bold text-white">FILTRAR</button>
   <SituacaoPendenciasFiltro key={situacao} inicial={situacao}/>
  </form>
  {situacao!=="todos"&&!lista.length&&<p className="mt-4 rounded-lg bg-white p-3 text-sm text-slate-700">NENHUM VÍNCULO COM A SITUAÇÃO SELECIONADA.</p>}
  {situacao==="todos"&&filtroColaborador&&!lista.length&&<p className="mt-4 rounded-lg bg-white p-3 text-sm text-slate-700">NENHUM VÍNCULO DO COLABORADOR NOS FILTROS SELECIONADOS.</p>}
  <div className="mt-4 grid gap-4 lg:grid-cols-2">{associacoesExibidas.map(associacao=>{
   const colaboradores=lista.filter(u=>u.associacao===associacao);
   const total=pendenciasPorAssociacao.get(associacao)||0;
   const semAtivos=!colaboradores.length;
   return <ModuloRecolhivel key={associacao} className={`rounded-xl border p-4 ${semAtivos?"border-red-200 bg-red-50":total?"border-amber-100 bg-white":"border-emerald-200 bg-emerald-50"}`} titulo={associacao} memoria={`pendencias-documentais-${associacao}`}>
    <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3"><h3 className="font-black text-emerald-950">{associacao}</h3><span className={`rounded-full px-3 py-1 text-xs font-bold ${semAtivos?"bg-red-100 text-red-900":total?"bg-amber-100 text-amber-900":"bg-emerald-100 text-emerald-900"}`}>{semAtivos?"PENDÊNCIA CADASTRAL":total?`${total} DOCUMENTO(S) PENDENTE(S)`:"ASSOCIAÇÃO SEM PENDÊNCIAS"}</span></div>
    {semAtivos?<p className="mt-3 rounded-lg bg-white p-3 text-sm font-bold text-red-800">NENHUM COLABORADOR ATIVO CADASTRADO NAS COMPETÊNCIAS SELECIONADAS. NÃO FOI POSSÍVEL VALIDAR A ENTREGA DOS DOCUMENTOS.</p>:<div className="mt-3 space-y-3">{colaboradores.map(u=>{
     const meses=[...u.competencias].sort();const pendente=u.documentosPendentes>0;const emailPendente=pendente?emailDePendencias(u,pendenciasEmail):null;
     return <article aria-label={`Situação de ${u.nomeCompleto}`} key={chave(u)} className={`rounded-lg border p-3 text-sm ${pendente?"border-slate-100 bg-slate-50":"border-emerald-200 bg-emerald-50"}`}>
      <div className="flex flex-wrap items-start justify-between gap-2"><p className="font-bold">{u.nomeCompleto}{municipiosPorColaborador.get(u.id)&&<span className="font-medium text-slate-600"> · {municipiosPorColaborador.get(u.id)}</span>}</p><span className={`rounded-full px-2 py-1 text-[10px] font-black ${pendente?"bg-amber-100 text-amber-950":"bg-emerald-100 text-emerald-900"}`}>{pendente?"COM PENDÊNCIAS":"DOCUMENTAÇÃO EM DIA"}</span></div>
      <p className="mt-1 break-words text-slate-500">{u.cargo} · {u.email}</p>
      {pendente&&pendenciasEmail.length>0&&(emailPendente?<div className="mt-3"><div className="flex flex-wrap gap-2"><a href={emailPendente.gmailHref} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center justify-center rounded-lg bg-emerald-800 px-3 py-2 text-xs font-bold text-white" aria-label={`Escolher conta do Gmail para enviar as pendências de ${u.nomeCompleto}`}>ESCOLHER CONTA DO GMAIL</a><a href={emailPendente.href} className="inline-flex min-h-10 items-center justify-center rounded-lg border border-emerald-800 px-3 py-2 text-xs font-bold text-emerald-900" aria-label={`Abrir no aplicativo de e-mail as pendências de ${u.nomeCompleto}`}>APLICATIVO DE E-MAIL</a></div><p className="mt-1 text-xs text-slate-500">Escolha a conta do Gmail que fará o envio. O destinatário, o assunto e a mensagem com o nome do colaborador já estarão preenchidos.</p></div>:<p className="mt-2 text-xs font-bold text-amber-900">ATUALIZE O E-MAIL DO COLABORADOR PARA PREPARAR A MENSAGEM.</p>)}
      {!pendente&&<p className="mt-2 text-xs font-bold text-emerald-800">SEM PENDÊNCIAS NAS COMPETÊNCIAS SELECIONADAS.</p>}
      <div className="mt-3 space-y-3">
       <section aria-label="PRESTAÇÃO DE CONTAS" className="border-t border-slate-200 pt-3">
        <h4 className="text-xs font-black text-slate-800">PRESTAÇÃO DE CONTAS</h4>
        <div className="mt-2 flex flex-wrap items-start gap-2">{meses.map(m=>{
         const id=obterPrestacaoId(u,m);
         return <CompetenciaDocumento key={m} mes={m} falta={faltantesPrestacao.has(`${chave(u)}|${m}`)}
          descricao={`prestação de contas de ${u.nomeCompleto}`}
          documentos={id===undefined?[]:[{href:`/api/prestacao/pdf?id=${id}&visualizar=1`,nome:"Prestação de contas"}]}/>;
        })}</div>
       </section>
       <section aria-label="NOTAS FISCAIS DE SERVIÇO" className="border-t border-slate-200 pt-3">
        <h4 className="text-xs font-black text-slate-800">NOTAS FISCAIS DE SERVIÇO</h4>
        <div className="mt-2 flex flex-wrap items-start gap-2">{meses.map(m=>{
         const notas=notasPorCompetencia.get(chaveArquivoNotaServico(associacao,u.id,m))??[];
         return <CompetenciaDocumento key={m} mes={m} falta={faltantesNotas.has(`${chave(u)}|${m}`)}
          descricao={`nota fiscal de serviço de ${u.nomeCompleto}`}
          documentos={notas.map(nota=>({href:`/api/admin/documentos-associacao/arquivo?key=${encodeURIComponent(nota.key)}`,nome:nota.nome}))}/>;
        })}</div>
       </section>
      </div>
     </article>;
    })}</div>}
   </ModuloRecolhivel>;
  })}{situacao==="todos"&&!nomesAssociacoes.length&&<p className="rounded-xl bg-white p-5 text-sm font-bold text-slate-600 lg:col-span-2">NENHUMA ASSOCIAÇÃO ATIVA CADASTRADA.</p>}</div>
 </ModuloRecolhivel>;
}


type ReportagemImprensa = { titulo: string; veiculo: string; url: string; data: number | null };

function campoDoFeed(item: string, campo: "title" | "source" | "link" | "pubDate") {
 const valor = item.match(new RegExp(`<${campo}(?:\\s[^>]*)?>([\\s\\S]*?)</${campo}>`, "i"))?.[1] ?? "";
 const entidades: Record<string, string> = {amp:"&", quot:'"', apos:"'", lt:"<", gt:">"};
 return valor.replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, "$1").replace(/&(amp|quot|apos|lt|gt|#\d+|#x[\da-f]+);/gi, (original, codigo: string) => {
  if (!codigo.startsWith("#")) return entidades[codigo.toLowerCase()] ?? original;
  const numero = codigo[1]?.toLowerCase() === "x" ? Number.parseInt(codigo.slice(2), 16) : Number(codigo.slice(1));
  return numero > 0 && numero <= 0x10ffff ? String.fromCodePoint(numero) : original;
 }).trim();
}

function lerReportagensImprensa(xml: string) {
 if (!/<rss[\s>]/i.test(xml)) throw new Error("Feed inválido");
 const reportagens: ReportagemImprensa[] = [];
 for (const [item] of xml.matchAll(/<item(?:\s[^>]*)?>[\s\S]*?<\/item>/gi)) {
  const titulo = campoDoFeed(item,"title");
  const veiculo = campoDoFeed(item,"source");
  const link = campoDoFeed(item,"link");
  if (!titulo || !link) continue;
  let url: URL;
  try { url = new URL(link); } catch { continue; }
  if (url.protocol !== "https:" || url.hostname !== "news.google.com" || !/^\/(?:rss\/)?articles\//.test(url.pathname)) continue;
  const data = Date.parse(campoDoFeed(item,"pubDate"));
  const sufixo = " - " + veiculo;
  reportagens.push({titulo: veiculo && titulo.endsWith(sufixo) ? titulo.slice(0,-sufixo.length) : titulo, veiculo, url:url.href, data:Number.isFinite(data) ? data : null});
 }
 return reportagens;
}

const reportagensDeReferencia: ReportagemImprensa[] = [
 {
  "titulo": "Projeto Arranjos Produtivos será ampliado aos 78 municípios do Espírito Santo em 2027",
  "veiculo": "Conexão Safra",
  "url": "https://news.google.com/rss/articles/CBMizAFBVV95cUxPRk9tOFVLV1BuakZleWNZQnpmeHNXSEVYU0JRUnZoNl9JMy1uOEpCWU45OE1LTXduemRlZ2hIM2hVakdTS3o3Vk1kMzVfaWY1d1pJcmN3ajlmWDRzazFUbm9YdlhkZmJKYzJ2c3oxU01qVDNyRzdtQmNONVI2ZC14OEtSOW1ETEdYRXY4VTJoRFU5SVRndVZxaC1HXzFaSHpRYW42enVjX2JnSE5DaUszdUdmNEItdVV4OTNqNkY3eGNRM0NZZlhuWFlsOUw?oc=5",
  "data": 1783580400000
 },
 {
  "titulo": "Ibitirama entrega cerca de 40 mil mudas de café arábica pelo projeto Arranjos Produtivos",
  "veiculo": "A Notícia do Caparaó",
  "url": "https://news.google.com/rss/articles/CBMiygFBVV95cUxQN3Bob2dEYlRDMUN6d2tXZVFmQ01pQWZlOVE2SzVQTlNfdnRlcXhaUi01TlhuREJ5Nld1SzBqeVYyYUUwdHQweXJnSklDbTc2THV3RUwyVk43by1QRE1teHZDSl9pZHdRZEVNZTM4ZTh6YUFZcEpxdTJkNVlnbVBBTkl1c3dOajRaaHFVTDM1R001SUk4a3ZTRGppaE1tQkU2MFFfcV9Damk1blVqZzVXY3NjMnRJUS04VXhrOGoxbVNVb3cyV2pLeWhB?oc=5",
  "data": 1796409291000
 },
 {
  "titulo": "Governo e Assembleia anunciam parceria para ampliar projeto de apoio à agricultura familiar no ES",
  "veiculo": "ES Hoje",
  "url": "https://news.google.com/rss/articles/CBMi0wFBVV95cUxNcl9mdlBaUG81bVNPUjVuUGJjNUFyZ1V1VVkzNFlVTGwtc0lxQ0wtVkF2TmVaU3ZVQkNJLVMyOFVQOG9IeE5pR29ib0lFRW5fY1BUR0FlV2NVTkk4cklhMjJMNnhQUHItZFFRQWVhYnNmbThzMXA3UzZ5Q2FpSG5UeloxbkRHajNTOHM5MWFWaXhHTExoUXg2MXpkQWpTNXdkVGpFa3BKN1RSOFJJTURwUHdzaGlUZXFaZ3NmWHhXNXVhU3ZUSm1Ga01HQkNvYzRuNTRB?oc=5",
  "data": 1783580400000
 },
 {
  "titulo": "Pancas recebe Arranjos Produtivos e escolhe culturas de abacaxi e citros",
  "veiculo": "ES1",
  "url": "https://news.google.com/rss/articles/CBMilwFBVV95cUxOd2lpR0JjWDgwU3lvWVIzRVZsWTVsWjBWZm16LW1lcWQwZkM4M2dQelQ5QkNGYVlMSkJweVBqOFpabEhuTXdlcHF1N3N6VmprLXpRNE9HUGFOamJfVGgwWFk3clJULUNaN25MLVlNUUk2OUtlVm5BNXBYYzlUNHZvOHJyMjJmcFYxSVpoQ3FYQkhIU1BaYTNr?oc=5",
  "data": 1773903600000
 },
 {
  "titulo": "Cacau no ES: doação de mudas projeta avanço do setor; entenda",
  "veiculo": "ES Brasil",
  "url": "https://news.google.com/rss/articles/CBMiggFBVV95cUxPQU1vRGVLTEZPOVpZUUJKd1I3Sm53a3ZzaTBmQjJlb0h5dEQtd1AyRUJCdVgteUprQWU2Wnk1T3ZrOGNLWVVGN2E2dEVtbEc3U1E1NFNzUmlzal9fZFNZNkxEZkJkWkZJVlB4MzI1MW1ybC1NS3VpSW1nTFBhTGtPb0NR?oc=5",
  "data": 1779346800000
 },
 {
  "titulo": "Arranjos Produtivos: quando o Legislativo chega ao campo e gera desenvolvimento",
  "veiculo": "Conexão Safra",
  "url": "https://news.google.com/rss/articles/CBMixAFBVV95cUxNNWRXbnRJcEZQQ2NwUklsOUxRQ3dUWHpZYXR4ZWlnUnNCLWcxV1Bsc2VZS3ZFdWlvckE2Z3NKUmFSSzZJMHJQdGdfUVRiWVl1bVNPRlFXRnh5WXYxdll0NDRBTDZVcnFIeUppNHQ2eVAtWnViZy1aYlFrOE04VWpfckc5TU5Tdy1JTGlfWkt2WmpIZTNlSHVJREZ5SDd1TE9DYnBjM3o3YXcxUnNhaG42d3JBbXo0MjA0QXBXNjZLdVRZU19E?oc=5",
  "data": 1773990000000
 },
 {
  "titulo": "Projeto Arranjos Produtivos realiza entrega de mudas de frutas em Nova Venécia",
  "veiculo": "Prefeitura de Nova Venécia",
  "url": "https://news.google.com/rss/articles/CBMiswFBVV95cUxOT3FvSDJDYk5MMnVwQjZoU1BGOW5rVGRTa1h6ZmdKN2pLUmowTGVNRHNXdThhU3hMaHhWelpqSTBZMmJJR3NkaWUzYjdlTm1qb1F6eEdoVldDY1lZSXdVWk5iQlZ5aHZOR2dlVmtzSG5Lc3BSQUZRRzJDUTk1R1NfejFaZTk3RDFYX1VTVjJ3ZVp5Tm8wWkJUZDNYVlY3bndlUEEwRGtTZnlyMHkxbUx3TVhuMA?oc=5",
  "data": 1761289200000
 },
 {
  "titulo": "Projeto incentiva cultivo de cacau e entrega quase 3 mil mudas a produtores em Conceição do Castelo (ES)",
  "veiculo": "Mercado do Cacau",
  "url": "https://news.google.com/rss/articles/CBMizgFBVV95cUxOMDlGRm1SZkN4dmQ2QXhxaW9fX0pDQmRZYXRHY1FJcW1WMklYVGQyVWF4cDlCU2oxcEg3el8tQk1lMm82THF4UGFjN2pXdWdwQzBBUkp0NmpnaDVZWHk0QUxRb0pmeG1FX2hXSXNpRXlEZnFFMWFNNUdOcmFNNU5mWERoY3ZoanRobmI5YVJmZGhPNUFEdXRwenBQSFF1dGg2QjVnNDY4VW4wUjU1OVY3eGRRM2Z2LUx1UlFlMEZ4S2huc1F2djlkZ2JiSkdPQQ?oc=5",
  "data": 1772852698000
 },
 {
  "titulo": "Assembleia entrega 6,2 mil mudas de cacau em Alto Rio Novo",
  "veiculo": "es1.com.br",
  "url": "https://news.google.com/rss/articles/CBMigwFBVV95cUxPRlI5bXRaSDFOalIzVXFSWjN4S2NxVzllSmVYTkdlaEg3WFhIdjRxZFduS0dfTGcxN3JHdTBhRDRQcVFESmF3QjVpRFlYVGJBMWE3ZWliUmVMb2trekU0NWxXZ21OaUpnUmJ5V0R0WWN2X041OTBZSEF0R1daZkdhMEFHYw?oc=5",
  "data": 1779260400000
 },
 {
  "titulo": "Projeto Arranjos Produtivos já entregou mais de 1 milhão de mudas para agricultores capixabas",
  "veiculo": "A Gazeta",
  "url": "https://news.google.com/rss/articles/CBMi2wFBVV95cUxPQkRFX0kyeUVEY1dyRGNKZkEzalJwcU0yaGVzNXZjSkg2eUV6MWdGR2dqRnBrQmRENERhQ2VJWDF5Z1dWWFcyWFBiazRHNkx2NElFLTViLU9MQ0VRTU5ORGt1MjZmREFUV1FzYkhVXzVhWFc1MFB1bmtId3pYYnpVaUtwZ1lfTENVcHc0b2pqSWxxcjhud0h6clJUSWF5bDA2Wk4wMXN1WF9BMUQ3Ui03N1BheDVZMUIwbXdIV2xyQVlJNVlXbTAwTkdxZlZHaFBOOVh5Y1FtN3BRaXM?oc=5",
  "data": 1757919600000
 },
 {
  "titulo": "CAPARAÓ: Arranjos Produtivos chega a Anchieta e Alegre/ES",
  "veiculo": "Jornal Espírito Santo Notícias",
  "url": "https://news.google.com/rss/articles/CBMimgFBVV95cUxNZlVlWXpOTkdWMU04NmNZYldnQjlVdVBNOHV5U0xPREQtaExDQndGeVVYZzNXYU50eGxmMVpaS1FuN25RVTMtaDVlUnoyNjd1LUVKNEd0Z2U3OUFNXzBvRXZHVTdPSDl2S1oycjhnYTBOb1g4eF9naEpvR0ptSkpETzJ2elViOFJETzNqRmlPcFBUaEVpVEppUFBB?oc=5",
  "data": 1713510000000
 },
 {
  "titulo": "Projeto Arranjos Produtivos apoia agroindústrias familiares em Itapemirim e outros municípios",
  "veiculo": "Jornal do ES",
  "url": "https://news.google.com/rss/articles/CBMivAFBVV95cUxPdV9pQnI4TVhGZDVpV2hDRE5BQ0RvUjIzMWI2NzdPTlZoYXZ5b0tMUG5YWWhoQ21zMkdpQldQdlU0NVFmY1Z4czZBS0M5VjlmRTBjOFVwc1ZXazJSaW05OWZLaC1hZUVxNlZ4TjlHZ0VGcUhER1AyT3dxRXlQTVEwT1B6ckFNTnV3RUNVWnpEa09xMDlla2lIUmpFa2htR0RsRzJJNVFfM2ZzREZoMzhyRUIzZzlVTUp3YTI4Zw?oc=5",
  "data": 1754895600000
 }
];

async function buscarReportagensImprensa() {
 const consultas = ['"Arranjos Produtivos" "Espírito Santo"', '"Semeando Desenvolvimento com Sustentabilidade"'];
 const resultados = await Promise.allSettled(consultas.map(async q => {
  const params = new URLSearchParams({q, hl:"pt-BR", gl:"BR", ceid:"BR:pt-419"});
  const controle = new AbortController();
  const prazo = setTimeout(() => controle.abort(), 10_000);
  try {
   const resposta = await fetch("https://news.google.com/rss/search?" + params, {signal:controle.signal});
   if (!resposta.ok) throw new Error("Feed indisponível");
   return lerReportagensImprensa(await resposta.text());
  } finally {
   clearTimeout(prazo);
  }
 }));
 const unicas = new Map<string, ReportagemImprensa>();
 for (const resultado of resultados) {
  if (resultado.status !== "fulfilled") continue;
  for (const reportagem of resultado.value) {
   const chave = [reportagem.titulo, reportagem.veiculo].join("|").toLocaleLowerCase("pt-BR");
   if (!unicas.has(chave)) unicas.set(chave, reportagem);
  }
 }
 const usandoReferencia = !unicas.size && resultados.every(r=>r.status==="rejected");
 if (usandoReferencia) return {reportagens:reportagensDeReferencia, falhas:resultados.length, usandoReferencia};
 return {usandoReferencia, reportagens:[...unicas.values()].sort((a,b)=>(b.data ?? 0)-(a.data ?? 0)).slice(0,30), falhas:resultados.filter(r=>r.status==="rejected").length};
}

async function Imprensa({associacoes, entregas, totalMudas}: {
 associacoes: Array<{nome:string; razaoSocial:string|null; municipiosJson:string}>;
 entregas: Array<{municipio:string; quantidade:number}>;
 totalMudas:number;
}) {
 const {reportagens, falhas, usandoReferencia} = await buscarReportagensImprensa();
 const parceiros = associacoes.map(({nome,razaoSocial,municipiosJson})=>{
  let municipios: unknown;
  try { municipios = JSON.parse(municipiosJson); } catch { municipios = []; }
  return {nome, razaoSocial, municipios:Array.isArray(municipios) ? municipios.filter((m):m is string=>typeof m==="string"&&!!m.trim()).map(m=>m.trim()) : []};
 }).sort((a,b)=>a.nome.localeCompare(b.nome,"pt-BR"));
 const municipios = new Set(parceiros.flatMap(a=>a.municipios.map(chaveMunicipio)));
 const numero = new Intl.NumberFormat("pt-BR");
 const data = new Intl.DateTimeFormat("pt-BR",{dateStyle:"short",timeZone:"America/Sao_Paulo"});
 return <div className="mt-6 grid gap-5">
  <section className="rounded-2xl border bg-white p-5 shadow-sm">
   <h2 className="text-xl font-black text-emerald-950">Arranjos Produtivos — Semeando Desenvolvimento com Sustentabilidade</h2>
   <p className="mt-2 text-sm text-slate-700">O projeto atende agricultores familiares do Espírito Santo por meio de assistência técnica, mobilização, capacitações e entrega de mudas. A execução envolve associações e cooperativas locais.</p>
   <dl className="mt-4 grid gap-3 sm:grid-cols-3">
    {[[municipios.size,"Municípios vinculados"],[parceiros.length,"Associações Ativas"],[totalMudas,"Mudas com entrega registrada"]].map(([valor,rotulo])=><div key={rotulo} className="rounded-xl bg-emerald-50 p-4"><dt className="text-sm font-bold text-emerald-950">{rotulo}</dt><dd className="mt-1 text-2xl font-black">{numero.format(Number(valor))}</dd></div>)}
   </dl>
   <details className="mt-5 border-t pt-4">
    <summary className="cursor-pointer font-bold text-emerald-900">Associações e municípios vinculados</summary>
    <ul className="mt-2 divide-y">{parceiros.map(a=><li className="py-2 text-sm" key={a.nome}><strong>{a.razaoSocial || a.nome}</strong>{!!a.municipios.length&&<p className="text-slate-700">{a.municipios.join(" · ")}</p>}</li>)}</ul>
   </details>
   {!!entregas.length&&<details className="mt-4 border-t pt-4">
    <summary className="cursor-pointer font-bold text-emerald-900">Entregas registradas por município</summary>
    <ul className="mt-2 divide-y">{entregas.map(item=><li className="flex justify-between gap-3 py-2 text-sm" key={item.municipio}><span>{item.municipio}</span><strong>{numero.format(item.quantidade)}</strong></li>)}</ul>
   </details>}
  </section>
  <section className="rounded-2xl border bg-white p-5 shadow-sm">
   <div className="flex flex-wrap items-center justify-between gap-3">
    <h2 className="text-lg font-black text-emerald-950">Reportagens na internet</h2>
    <a href="https://news.google.com/search?q=%22Arranjos+Produtivos%22+%22Esp%C3%ADrito+Santo%22&amp;hl=pt-BR&amp;gl=BR&amp;ceid=BR%3Apt-419" target="_blank" rel="noopener noreferrer" className="text-sm font-bold text-emerald-900 underline">Buscar no Google Notícias</a>
    <a href="/admin?aba=imprensa" className="rounded-lg border px-3 py-2 text-sm font-bold text-emerald-900">Atualizar busca</a>
   </div>
   <p className="mt-2 text-sm text-slate-600">Busca automática no Google Notícias. Confira a pertinência de cada resultado no veículo antes de divulgar.</p>
   {!!falhas&&<p role="status" className="mt-3 text-sm text-amber-900">{usandoReferencia?"A atualização está indisponível. Exibindo o levantamento de 10/12/2026.":reportagens.length?"Parte da busca está indisponível no momento.":"Não foi possível completar a busca agora."}</p>}
   {reportagens.length ? <ul className="mt-3 divide-y">{reportagens.map(item=><li className="py-3" key={item.url}><a href={item.url} target="_blank" rel="noopener noreferrer" className="font-bold text-emerald-900 underline">{item.titulo}</a>{(item.veiculo || item.data !== null)&&<p className="mt-1 text-sm text-slate-600">{[item.veiculo,item.data!==null?data.format(item.data):""].filter(Boolean).join(" · ")}</p>}</li>)}</ul> : !falhas&&<p className="mt-4 text-sm">Nenhuma reportagem encontrada nas buscas atuais.</p>}
  </section>
 </div>;
}


async function AgendaComunicacao() {
 const agenda = await carregarAgenda().then(itens => ordenarAgenda(mesclarAgenda(itens).filter(item => item.status === "confirmada"), "previsao"), () => null);
 const situacoes = {
  "sem-data": "Sem data", programada: "Programada", confirmada: "Confirmada",
  concluida: "Concluída", cancelada: "Cancelada",
 };
 return <section aria-label="Programação de entregas" className="mt-6 rounded-2xl border bg-white p-4 shadow-sm sm:p-5">
  {agenda === null ? <p role="status" className="text-sm text-amber-900">Não foi possível carregar a agenda. Atualize a página para tentar novamente.</p> :
   !agenda.length ? <p className="text-sm text-slate-600">Nenhuma entrega confirmada na agenda.</p> :
   <div className="overflow-x-auto">
    <table className="w-full min-w-[620px] text-left text-sm">
     <thead><tr className="border-b bg-emerald-50 text-emerald-950">
      <th scope="col" className="p-3">Município</th>
      <th scope="col" className="p-3">Data e local</th>
      <th scope="col" className="p-3">Culturas e quantidade</th>
      <th scope="col" className="p-3">Situação</th>
     </tr></thead>
     <tbody className="divide-y">
      {agenda.map(item => <tr key={item.id}>
       <th scope="row" className="p-3">
        <span className="block">{item.municipio}</span>
        <BotaoConviteAgenda item={{municipio:item.municipio, previsao:item.previsao, horario:item.horario,
         endereco:item.endereco, culturas:item.culturas, quantidade:item.quantidade}}/>
       </th>
       <td className="p-3"><span>{item.previsao || "Data a definir"}{item.horario && " · " + item.horario}</span>{item.endereco && <span className="block text-slate-600">{item.endereco}</span>}</td>
       <td className="p-3">{[item.culturas, item.quantidade].filter(Boolean).join(" · ") || "—"}</td>
       <td className="p-3">{situacoes[item.status]}</td>
      </tr>)}
     </tbody>
    </table>
   </div>}
 </section>;
}
