import {chaveMunicipio} from "@/lib/associacoes-municipios";
import {listarAtividadesDeMudasOficiais} from "@/db/entregas-mudas";
import {listarAgricultores} from "@/db/agricultores";
import {ehEntregaMudas,quantidadeEntregue,tipoMudaEntregue} from "@/lib/entregas-mudas";
import {sql,eq} from "drizzle-orm";
import {getDb} from "@/db";
import {associacoes,colaboradores} from "@/db/schema";
import {consolidarMapa,tecnicoCampoAtivo} from "@/lib/mapa-municipios";
export const runtime="edge";
export async function GET(){
 try{const db=getDb();const [grupos,pessoas,registros,cadastros,entregas,agricultores]=await Promise.all([
 db.select({nome:associacoes.nome,municipiosJson:associacoes.municipiosJson}).from(associacoes).where(eq(associacoes.ativo,true)),
 db.select({authUserId:colaboradores.authUserId,nomeCompleto:colaboradores.nomeCompleto,cargo:colaboradores.cargo,municipiosAtendidosJson:colaboradores.municipiosAtendidosJson,dataSaida:colaboradores.dataSaida}).from(colaboradores),
 db.all<{municipio:string;atendimentos:number;produtores:number;eventos:number;competencia:string}>(sql`SELECT COALESCE(json_extract(a.value,'$.municipio'),'') as municipio,
 SUM(CASE WHEN lower(replace(COALESCE(json_extract(a.value,'$.tipoAtividade'),'Visita Técnica'),'É','é'))='visita técnica' THEN 1 ELSE 0 END) as atendimentos,
 COUNT(DISTINCT CASE WHEN lower(replace(COALESCE(json_extract(a.value,'$.tipoAtividade'),'Visita Técnica'),'É','é'))='visita técnica' THEN NULLIF(upper(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(trim(COALESCE(json_extract(a.value,'$.agricultor'),json_extract(a.value,'$.beneficiario'),'')),'á','A'),'à','A'),'â','A'),'ã','A'),'Á','A'),'À','A'),'Â','A'),'Ã','A'),'é','E'),'ê','E'),'É','E'),'Ê','E'),'í','I'),'Í','I'),'ó','O'),'ô','O'),'õ','O'),'Ó','O'),'Ô','O'),'Õ','O'),'ú','U'),'ü','U'),'Ú','U'),'Ü','U'),'ç','C'),'Ç','C')), '') END) as produtores,
 SUM(CASE WHEN lower(replace(COALESCE(json_extract(a.value,'$.tipoAtividade'),'Visita Técnica'),'É','é')) NOT IN ('visita técnica','entrega de mudas') THEN 1 ELSE 0 END) as eventos, MAX(p.competencia) as competencia
 FROM prestacoes p, json_each(p.atividades_json) a WHERE p.competencia >= '2026-01' AND p.competencia < '2027-01' AND COALESCE(json_extract(a.value,'$.executada'),1)!=0 GROUP BY municipio`),
 db.all<{nome:string;municipio:string}>(sql`SELECT COALESCE(json_extract(a.value,'$.agricultor'),'') as nome, COALESCE(json_extract(a.value,'$.municipio'),'') as municipio FROM colaboradores c, json_each(c.atendimentos_json) a`),
 listarAtividadesDeMudasOficiais(Array.from({length:12},(_,i)=>`2026-${String(i+1).padStart(2,"0")}`)),
 listarAgricultores(),
 ]);
 // Mesma origem e leitura do consolidado administrativo, nas competências de 2026.
 const atividades = entregas.flatMap(registro => {
  const atividade = JSON.parse(registro.atividadeJson) as Record<string, unknown>;
  if (!ehEntregaMudas(atividade) || atividade.executada === false) return [];
  const quantidade = quantidadeEntregue(atividade);
  if (quantidade <= 0) return [];
  return [{usuario:registro.authUserId, municipio:String(atividade.municipio || "Não informado").trim(),
   tipo:"Entrega de mudas", produtor:"", competencia:registro.competencia, executada:true,
   quantidade, tipoMuda:tipoMudaEntregue(atividade)}];
 });
 const totalMudas = atividades.reduce((total, atividade) => total + atividade.quantidade, 0);
 const municipios=consolidarMapa(grupos,pessoas,atividades,[...agricultores,...cadastros]);
 for(const r of registros){const m=municipios.find(m=>chaveMunicipio(m.nome)===chaveMunicipio(r.municipio));if(m){m.atendimentos+=Number(r.atendimentos)||0;m.produtores+=Number(r.produtores)||0;m.eventos+=Number(r.eventos)||0;if(r.competencia>m.ultimaCompetencia)m.ultimaCompetencia=r.competencia;}}
 return Response.json({municipios,totalMudas,totalTecnicos:new Set(pessoas.filter(tecnicoCampoAtivo).map(p=>p.authUserId)).size,atualizadoEm:new Date().toISOString()},{headers:{"Cache-Control":"no-store, max-age=0"}});
 }catch(error){console.error('mapa_municipios',error);return Response.json({message:"Não foi possível consultar os indicadores agora."},{status:503});}
}
