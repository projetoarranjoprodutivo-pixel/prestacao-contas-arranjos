import {env} from "cloudflare:workers";
import {and,eq,sql} from "drizzle-orm";
import {getAdminUser} from "@/lib/admin";
import {getDb} from "@/db";
import {associacoes,colaboradores,planosTrabalho,prestacoes} from "@/db/schema";
import {relatorioNarrativoDouglas,chaveTexto,confirmarImportacaoSchema,listaJson,unirAtividades,type AtividadeImportada} from "@/lib/importacao-relatorios";
import {preencherDuracao,minutosDaAtividade,apurarDuracoesRelatorio} from "@/lib/duracao-relatorios";
import { consultorDeAgroindustria, MINUTOS_DIAGNOSTICO_AGROINDUSTRIA } from "@/lib/relatorios-narrativos";
export const runtime="edge";
const hash=async(bytes:ArrayBuffer)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),v=>v.toString(16).padStart(2,"0")).join("");
type Anexo={key:string;nome:string;tipo:string;importacaoHash?:string;dadosHash?:string;diagnosticoAgroindustria?:boolean;diagnosticoIntegral?:boolean;complementoRelatorio?:boolean};
export async function POST(request:Request){
 if(!await getAdminUser())return Response.json({message:"ACESSO RESTRITO."},{status:403});
 try{
 if(!env.BUCKET)return Response.json({message:"ARMAZENAMENTO INDISPONÍVEL."},{status:503});
 const form=await request.formData(),dados=confirmarImportacaoSchema.parse(JSON.parse(String(form.get("dados")||""))),arquivo=form.get("arquivo");
 if(!(arquivo instanceof File)||arquivo.type!=="application/pdf"||!arquivo.size||arquivo.size>20*1024*1024)return Response.json({message:"ENVIE O PDF ORIGINAL DE ATÉ 20 MB."},{status:400});
 const bytes=await arquivo.arrayBuffer();if(new TextDecoder().decode(bytes.slice(0,5))!=="%PDF-")return Response.json({message:"O ARQUIVO NÃO É UM PDF VÁLIDO."},{status:400});
 const db=getDb(),pessoa=await db.query.colaboradores.findFirst({where:eq(colaboradores.id,dados.colaboradorId)});if(!pessoa)return Response.json({message:"COLABORADOR NÃO ENCONTRADO."},{status:404});
 const agroindustria = dados.diagnosticoAgroindustria === true;
 const diagnostico = agroindustria || dados.diagnosticoIntegral === true;
 if(dados.anexarComplemento && (!diagnostico || dados.atividades.length)){
  return Response.json({message:"O COMPLEMENTO DEVE SER ENVIADO COMO PDF INTEGRAL."},{status:400});
 }
 if(agroindustria && !consultorDeAgroindustria(pessoa.cargo)){
  return Response.json({message:"SELECIONE O CADASTRO DO CONSULTOR DE AGROINDÚSTRIA PARA IMPORTAR O DIAGNÓSTICO INTEGRAL."},{status:400});
 }
 if(diagnostico && dados.atividades.length)return Response.json({message:"O DIAGNÓSTICO INTEGRAL DEVE SER IMPORTADO COMO PDF."},{status:400});
 if(!diagnostico && !dados.atividades.length){
  return Response.json({message:"CONFIRA AS ATIVIDADES ANTES DE SALVAR."},{status:400});
 }
 const narrativo=relatorioNarrativoDouglas(pessoa);
 if(!narrativo&&dados.atividades.some(a=>!a.data))return Response.json({message:"CONFIRA AS DATAS DAS ATIVIDADES ANTES DE SALVAR."},{status:400});
 const associacao=await db.query.associacoes.findFirst({where:and(eq(associacoes.nome,dados.associacao),eq(associacoes.ativo,true))});if(!associacao)return Response.json({message:"SELECIONE UMA ASSOCIAÇÃO ATIVA."},{status:400});
 const condicao=and(eq(prestacoes.authUserId,pessoa.authUserId),eq(prestacoes.competencia,dados.competencia));
 const condicaoPlano=and(eq(planosTrabalho.authUserId,pessoa.authUserId),eq(planosTrabalho.competencia,dados.competencia));
 const [existente,plano]=await Promise.all([db.query.prestacoes.findFirst({where:condicao}),db.query.planosTrabalho.findFirst({where:condicaoPlano})]);
 if((existente?.atualizadoEm??null)!==dados.versaoPrestacao||(plano?.atualizadoEm??null)!==dados.versaoPlano)return Response.json({message:"OS REGISTROS DESTE MÊS FORAM ALTERADOS. ATUALIZE A CONFERÊNCIA DO DESTINO ANTES DE SALVAR."},{status:409});
 const digest=await hash(bytes);
 const anexos=listaJson<Anexo>(existente?.anexosJson);
 if(diagnostico){
  const vinculos = [pessoa.associacao, ...listaJson<string>(pessoa.associacoesJson)];
  if(!vinculos.some(v => v && chaveTexto(v) === chaveTexto(associacao.nome)) ||
     (existente && chaveTexto(existente.associacao) !== chaveTexto(associacao.nome))){
   return Response.json({message:"CONFIRA O VÍNCULO DO COLABORADOR COM A ASSOCIAÇÃO DESTA PRESTAÇÃO."},{status:409});
  }
  if(dados.anexarComplemento){
   if(!existente)return Response.json({message:"É NECESSÁRIO TER UMA PRESTAÇÃO SALVA PARA ANEXAR UM COMPLEMENTO."},{status:409});
   const key = `prestacoes/${pessoa.authUserId}/${dados.competencia}/complemento-${digest}.pdf`;
   if(anexos.some(a=>a.key===key||a.importacaoHash===digest)){
    return Response.json({message:"ESTE PDF JÁ CONSTA NA PRESTAÇÃO.",jaImportado:true});
   }
   const anexo:Anexo = {key,nome:arquivo.name,tipo:"application/pdf",importacaoHash:digest,complementoRelatorio:true};
   await env.BUCKET.put(key,bytes,{metadata:{contentType:"application/pdf"}});
   const registro=await db.update(prestacoes)
    .set({anexosJson:JSON.stringify([...anexos,anexo]),atualizadoEm:new Date().toISOString()})
    .where(and(condicao,eq(prestacoes.atualizadoEm,existente.atualizadoEm))).returning({id:prestacoes.id});
   if(!registro.length)return Response.json({message:"A PRESTAÇÃO FOI ALTERADA. ATUALIZE A CONFERÊNCIA ANTES DE SALVAR."},{status:409});
   return Response.json({message:`PDF COMPLEMENTAR SALVO NA PRESTAÇÃO: ${pessoa.nomeCompleto} · ${dados.competencia}.`});
  }
  const key = `prestacoes/${pessoa.authUserId}/${dados.competencia}/diagnostico-${digest}.pdf`;
  const anexo = {key,nome:arquivo.name,tipo:"application/pdf",importacaoHash:digest,...(agroindustria ? {diagnosticoAgroindustria:true} : {diagnosticoIntegral:true})};
  const values = {
   authUserId:pessoa.authUserId, competencia:dados.competencia, associacao:associacao.nome,
   municipio:existente?.municipio || "", atividadesJson:existente?.atividadesJson || "[]",
   totalMinutos:agroindustria ? MINUTOS_DIAGNOSTICO_AGROINDUSTRIA : (existente?.totalMinutos ?? 0), observacoes:existente?.observacoes || "",
   anexosJson:JSON.stringify([...anexos.filter(a => a.key !== key && !a.diagnosticoAgroindustria && !a.diagnosticoIntegral), anexo]),
   status:"importado", atualizadoEm:new Date().toISOString(),
  };
  if(anexos.some(a => a.key === key && (agroindustria ? a.diagnosticoAgroindustria : a.diagnosticoIntegral)) && existente?.totalMinutos === values.totalMinutos){
   return Response.json({message:"ESTE DIAGNÓSTICO JÁ CONSTA NA PRESTAÇÃO.",jaImportado:true});
  }
  await env.BUCKET.put(key,bytes,{metadata:{contentType:"application/pdf"}});
  const registro = existente
   ? await db.update(prestacoes).set(values).where(and(condicao,eq(prestacoes.atualizadoEm,existente.atualizadoEm))).returning({id:prestacoes.id})
   : await db.insert(prestacoes).values(values).onConflictDoNothing({target:[prestacoes.authUserId,prestacoes.competencia]}).returning({id:prestacoes.id});
  if(!registro.length)return Response.json({message:"A PRESTAÇÃO FOI ALTERADA. ATUALIZE A CONFERÊNCIA ANTES DE SALVAR."},{status:409});
  return Response.json({message:`DIAGNÓSTICO INTEGRAL SALVO NA PRESTAÇÃO: ${pessoa.nomeCompleto} · ${dados.competencia}${agroindustria ? " · 160:00" : ""}.`});
 }
 if(anexos.some(a => a.diagnosticoAgroindustria || a.diagnosticoIntegral)){
  return Response.json({message:"ESTA PRESTAÇÃO UTILIZA DIAGNÓSTICO INTEGRAL. IMPORTE O DIAGNÓSTICO PARA ATUALIZÁ-LA."},{status:409});
 }
 const dadosHash=await hash(new TextEncoder().encode(JSON.stringify({atividades:dados.atividades,descricao:dados.descricao,associacao:dados.associacao,modo:dados.modo})).buffer);
 if(anexos.some(a=>a.importacaoHash===digest&&a.dadosHash===dadosHash))return Response.json({message:"ESTE PDF E ESTAS ATIVIDADES JÁ FORAM IMPORTADOS. NENHUM REGISTRO DUPLICADO.",atividades:listaJson(existente?.atividadesJson).length,jaImportado:true});
 const key=`prestacoes/${pessoa.authUserId}/${dados.competencia}/importacao-${digest}.pdf`;
 await env.BUCKET.put(key,bytes,{metadata:{contentType:"application/pdf"}});
 const anexo={key,nome:arquivo.name,tipo:"application/pdf",importacaoHash:digest,dadosHash};
 const anexosFinais=[...anexos.filter(a=>a.key!==key),anexo];
 const novas = dados.atividades.map(a => {
  const atividade = preencherDuracao({ ...a, unidadeDuracao: "minutos" as const });
  return { ...atividade, duracao: atividade.duracao === "" ? "" : String(Number(atividade.duracao) / 60), unidadeDuracao: "horas" as const };
 });
 const anteriores = listaJson<AtividadeImportada>(existente?.atividadesJson);
 const atividades=(dados.modo==="substituir"?novas:unirAtividades(apurarDuracoesRelatorio(anteriores, existente?.totalMinutos || 0, plano?.status === "importado" && plano.associacao === existente?.associacao ? plano.agendaJson : undefined).itens,novas)).map(preencherDuracao);
 const agendaNova=novas.map(a=>({data:a.data,hora:a.hora,duracaoEstimada:a.duracao,municipio:a.municipio,comunidade:a.comunidade,propriedade:a.propriedade,agricultor:a.agricultor,telefone:a.telefone,tipoAtividade:a.tipoAtividade,tipoMuda:a.tipoMuda,quantidadeMudas:a.quantidadeMudas,observacao:a.resumo}));
 const agenda=dados.modo==="substituir"?agendaNova:unirAtividades(listaJson<typeof agendaNova[number]>(plano?.agendaJson),agendaNova);
 const descricao=dados.modo==="substituir"||!existente?.observacoes?dados.descricao:existente.observacoes.includes(dados.descricao)?existente.observacoes:[existente.observacoes,dados.descricao].filter(Boolean).join("\n\n");
 const agricultores=listaJson<Record<string,string>>(pessoa.atendimentosJson),porNome=new Map(agricultores.map(a=>[`${chaveTexto(a.agricultor||"")}|${chaveTexto(a.municipio||"")}`,a]));
 for(const a of dados.atividades)if(a.agricultor.trim()){const chave=`${chaveTexto(a.agricultor)}|${chaveTexto(a.municipio)}`;if(!porNome.has(chave))porNome.set(chave,{agricultor:a.agricultor,municipio:a.municipio,comunidade:a.comunidade,propriedade:a.propriedade,telefone:a.telefone});}
 const atualizadoEm=new Date().toISOString();
 const values={authUserId:pessoa.authUserId,competencia:dados.competencia,municipio:atividades.find(a=>a.municipio)?.municipio||"",associacao:dados.associacao,atividadesJson:JSON.stringify(atividades),totalMinutos:Math.round(atividades.reduce((soma,a)=>soma+minutosDaAtividade(a),0)),anexosJson:JSON.stringify(anexosFinais),observacoes:descricao,status:"importado",atualizadoEm};
 const planoValues={authUserId:pessoa.authUserId,competencia:dados.competencia,associacao:dados.associacao,agendaJson:JSON.stringify(agenda),status:"importado",atualizadoEm};
 // The NOT NULL constraint aborts the entire batch if one of the snapshots is stale.
 const usuarioComVersoesAtuais = sql<string>`CASE WHEN
   (SELECT ${prestacoes.atualizadoEm} FROM ${prestacoes} WHERE ${condicao}) IS ${dados.versaoPrestacao}
   AND (SELECT ${planosTrabalho.atualizadoEm} FROM ${planosTrabalho} WHERE ${condicaoPlano}) IS ${dados.versaoPlano}
   AND EXISTS (SELECT 1 FROM ${colaboradores} WHERE ${eq(colaboradores.id,pessoa.id)}
     AND ${eq(colaboradores.atualizadoEm,pessoa.atualizadoEm)})
   THEN ${pessoa.authUserId} ELSE NULL END`;
 await db.batch([db.insert(prestacoes).values({...values,authUserId:usuarioComVersoesAtuais}).onConflictDoUpdate({target:[prestacoes.authUserId,prestacoes.competencia],set:values}),db.insert(planosTrabalho).values(planoValues).onConflictDoUpdate({target:[planosTrabalho.authUserId,planosTrabalho.competencia],set:planoValues}),db.update(colaboradores).set({atendimentosJson:JSON.stringify([...porNome.values()]),atualizadoEm}).where(eq(colaboradores.id,pessoa.id))]);
 return Response.json({message:`IMPORTAÇÃO CONCLUÍDA: ${pessoa.nomeCompleto} · ${dados.competencia} · ${atividades.length} ATIVIDADES. PLANO, PRESTAÇÃO E PDF ORIGINAL SALVOS.`,atividades:atividades.length});
 }catch(error){
  let causa:unknown=error;
  while(causa instanceof Error){
   if(causa.message.includes("NOT NULL constraint failed: prestacoes.auth_user_id"))
    return Response.json({message:"OS REGISTROS FORAM ALTERADOS. ATUALIZE A CONFERÊNCIA ANTES DE SALVAR."},{status:409});
   causa=causa.cause;
  }
  console.error("confirmar_importacao_pdf",error);return Response.json({message:error instanceof Error&&error.name==="ZodError"?"CONFIRA OS CAMPOS DAS ATIVIDADES, DATAS E DURAÇÕES ANTES DE SALVAR.":"NÃO FOI POSSÍVEL SALVAR A IMPORTAÇÃO. CONFIRA OS DADOS E TENTE NOVAMENTE."},{status:400});}
}
