import { ativoNaCompetencia } from "@/lib/vinculo-colaborador";
import { categoriaDaNota } from "@/lib/classificacao-notas";
type ColaboradorNota={id:number;nomeCompleto:string;nomeEmpresarial:string|null;mei:string|null;email:string;cargo:string;associacao:string|null;associacoesJson:string;dataSaida?:string|null;dataAdmissao?:string|null};
type DocumentoNota={associacao:string;competencia:string;notasFiscaisJson:string};
export type VinculoNotaServico = { colaboradorId: number; competencia: string };
type ArquivoNota={vinculoPrestacao?:VinculoNotaServico;competencia?:string;origemLeitura?:string;categoriaNota?:string;nome?:string;descricao?:string;key?:string;fornecedor?:string;prestador?:string;cnpjPrestador?:string};

function normalizar(valor?:string|null){return String(valor||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^A-Z0-9]+/gi," ").trim().toUpperCase();}

// Siglas históricas representam a mesma associação, sem alterar os cadastros.
export function chaveAssociacaoNota(valor:string){const chave=normalizar(valor).replace(/ /g,"");return chave==="APROVIPA"?"APPROVIPA":chave;}

export function competenciaDaNota(nota:ArquivoNota,competenciaEnvio:string){
 if(nota.vinculoPrestacao)return nota.vinculoPrestacao.competencia;
 if(nota.competencia&&/^20\d{2}-(0[1-9]|1[0-2])$/.test(nota.competencia))return nota.competencia;
 if(nota.origemLeitura==="conteudo")return competenciaEnvio;
 const meses=["JANEIRO","FEVEREIRO","MARCO","ABRIL","MAIO","JUNHO","JULHO","AGOSTO","SETEMBRO","OUTUBRO","NOVEMBRO","DEZEMBRO"];
 // O nome costuma informar o mês do serviço; a emissão pode ser no mês seguinte.
 const nome=normalizar(nota.nome);
 const anoNome=nome.match(/\b(20\d{2})\b/)?.[1];
 const mesNome=meses.findIndex(m=>new RegExp(`\\b${m}\\b`).test(nome));
 if(mesNome>=0)return `${anoNome||competenciaEnvio.slice(0,4)}-${String(mesNome+1).padStart(2,"0")}`;
 const descricao=normalizar(nota.descricao);
 const referencia=descricao.match(/\bCOMPETENCIA\s+(JANEIRO|FEVEREIRO|MARCO|ABRIL|MAIO|JUNHO|JULHO|AGOSTO|SETEMBRO|OUTUBRO|NOVEMBRO|DEZEMBRO)\s+(?:DE\s+)?(20\d{2})\b/);
 if(referencia)return `${referencia[2]}-${String(meses.indexOf(referencia[1])+1).padStart(2,"0")}`;
 const numerica=descricao.match(/\bCOMPETENCIA\s+(20\d{2})\s+(0[1-9]|1[0-2])\b/);
 return numerica?`${numerica[1]}-${numerica[2]}`:competenciaEnvio;
}

export function associacoesDoColaborador(usuario:Pick<ColaboradorNota,"associacao"|"associacoesJson">){
  let lista:string[]=[];try{const dados=JSON.parse(usuario.associacoesJson||"[]");if(Array.isArray(dados))lista=dados.filter((item):item is string=>typeof item==="string"&&!!item.trim());}catch{}
  if(!lista.length&&usuario.associacao)lista=[usuario.associacao];return [...new Map(lista.map(nome=>[chaveAssociacaoNota(nome),nome])).values()];
}

function arquivos(valor:string){try{const dados=JSON.parse(valor);return Array.isArray(dados)?dados.filter((item):item is ArquivoNota=>!!item&&typeof item==="object"):[];}catch{return [];}}

function tokensIdentificadores(usuario:ColaboradorNota){
  const ignorados=new Set(["DE","DA","DO","DAS","DOS","E","MEI","LTDA","SERVICOS","AGROPECUARIOS","REPRESENTACOES"]);
  return [...new Set([usuario.nomeCompleto,usuario.nomeEmpresarial,usuario.email.split("@")[0]].flatMap(valor=>normalizar(valor).split(" ")).filter(parte=>parte.length>=4&&!ignorados.has(parte)&&!/^\d+$/.test(parte)))];
}

function prepararPerfil(usuario: ColaboradorNota, tokensUnicos: string[]) {
  return {
    id: usuario.id,
    cnpj: String(usuario.mei || "").replace(/\D/g, ""),
    nomes: [usuario.nomeCompleto, usuario.nomeEmpresarial].filter(Boolean).map(normalizar),
    candidatos: [usuario.nomeCompleto, usuario.nomeEmpresarial, usuario.email.split("@")[0]]
      .map(normalizar).filter(Boolean)
      .map(nome => ({ nome, partes: nome.split(" ").filter(parte => parte.length >= 3) })),
    tokensUnicos,
  };
}

function prepararNota(nota: ArquivoNota) {
  const lida = nota.origemLeitura === "conteudo";
  const texto = lida ? normalizar(nota.prestador) : normalizar(
    `${nota.nome || ""} ${nota.descricao || ""} ${nota.key?.split("/").pop() || ""} ${nota.fornecedor || ""} ${nota.prestador || ""} ${nota.cnpjPrestador || ""}`,
  );
  const digitos = lida ? String(nota.cnpjPrestador || "").replace(/\D/g, "") : texto.replace(/\D/g, "");
  return { lida, texto, digitos };
}

function correspondeAoPerfil(nota: ReturnType<typeof prepararNota>, perfil: ReturnType<typeof prepararPerfil>) {
  const { lida, texto, digitos } = nota;
  if (lida && digitos && perfil.cnpj) return digitos === perfil.cnpj;
  if (!texto) return false;
  if (lida) return perfil.nomes.some(nome => texto.includes(nome));
  return perfil.candidatos.some(({ nome, partes }) =>
    (nome.length >= 5 && texto.includes(nome)) ||
    (partes.length >= 2 && partes.filter(parte => texto.includes(parte)).length >= 2),
  ) || (perfil.cnpj.length >= 8 && digitos.includes(perfil.cnpj)) ||
    perfil.tokensUnicos.some(token => texto.includes(token));
}

export function notaPertenceAoColaborador(nota: ArquivoNota, usuario: ColaboradorNota, usuariosAssociacao: ColaboradorNota[]) {
  if (nota.vinculoPrestacao) return nota.vinculoPrestacao.colaboradorId === usuario.id;
  const outrosTokens = nota.origemLeitura === "conteudo"
    ? new Set<string>()
    : new Set(usuariosAssociacao.filter(outro => outro.id !== usuario.id).flatMap(tokensIdentificadores));
  const tokens = nota.origemLeitura === "conteudo" ? [] : tokensIdentificadores(usuario).filter(token => !outrosTokens.has(token));
  return correspondeAoPerfil(prepararNota(nota), prepararPerfil(usuario, tokens));
}

function ehNotaServico(nota:ArquivoNota){return categoriaDaNota(nota)==="servico";}

export type ArquivoNotaServico = { key: string; nome: string };

export function chaveArquivoNotaServico(associacao: string, colaboradorId: number, competencia: string) {
  return `${chaveAssociacaoNota(associacao)}|${colaboradorId}|${competencia}`;
}

export function avaliarNotasServico(
  usuarios: ColaboradorNota[],
  documentos: DocumentoNota[],
  competencias: string[],
  filtro?: { associacoes: ReadonlySet<string>; colaboradorId?: number },
){
  const meses = new Set(competencias);
  const porAssociacaoCompetencia = new Map<string, ArquivoNota[]>();
  for (const item of documentos) {
    const associacao = chaveAssociacaoNota(item.associacao);
    if (filtro && !filtro.associacoes.has(associacao)) continue;
    for (const nota of arquivos(item.notasFiscaisJson)) {
      const mes = competenciaDaNota(nota, item.competencia);
      if (!meses.has(mes) || !ehNotaServico(nota)) continue;
      const chave = `${associacao}|${mes}`;
      const grupo = porAssociacaoCompetencia.get(chave);
      if (grupo) grupo.push(nota);
      else porAssociacaoCompetencia.set(chave, [nota]);
    }
  }

  const grupos = new Map<string, { nome: string; vinculados: ColaboradorNota[] }>();
  for (const usuario of usuarios) {
    for (const nome of associacoesDoColaborador(usuario)) {
      const chave = chaveAssociacaoNota(nome);
      if (filtro && !filtro.associacoes.has(chave)) continue;
      const grupo = grupos.get(chave);
      if (grupo) {
        grupo.nome = nome;
        grupo.vinculados.push(usuario);
      } else {
        grupos.set(chave, { nome, vinculados: [usuario] });
      }
    }
  }

  const pendentes = [];
  const arquivosIdentificados = new Map<string, ArquivoNotaServico[]>();
  function registrarArquivo(associacao: string, colaboradorId: number, competencia: string, nota: ArquivoNota) {
    if (typeof nota.key !== "string" || !nota.key || (filtro?.colaboradorId !== undefined && colaboradorId !== filtro.colaboradorId)) return;
    const chave = chaveArquivoNotaServico(associacao, colaboradorId, competencia);
    const lista = arquivosIdentificados.get(chave);
    if (lista?.some(arquivo => arquivo.key === nota.key)) return;
    const arquivo = { key: nota.key, nome: nota.nome || "Nota fiscal" };
    if (lista) lista.push(arquivo);
    else arquivosIdentificados.set(chave, [arquivo]);
  }

  for (const [chave, { nome: associacao, vinculados }] of grupos) {
    for (const competencia of meses) {
      const ativos = vinculados.filter(usuario => ativoNaCompetencia(usuario, competencia));
      if (!ativos.length) continue;
      const notas = porAssociacaoCompetencia.get(`${chave}|${competencia}`) ?? [];
      const identificados = new Set<number>();
      let notasGenericasDisponiveis = 0;

      // A atribuição de uma nota genérica depende de todos os colegas ativos
      // da associação, mesmo quando apenas um colaborador será exibido.
      const tokensPorUsuario = new Map<number, string[]>();
      const frequencias = new Map<string, number>();
      for (const usuario of ativos) {
        const tokens = tokensIdentificadores(usuario);
        tokensPorUsuario.set(usuario.id, tokens);
        for (const token of tokens) frequencias.set(token, (frequencias.get(token) ?? 0) + 1);
      }
      const perfis = ativos.map(usuario => prepararPerfil(
        usuario, (tokensPorUsuario.get(usuario.id) ?? []).filter(token => frequencias.get(token) === 1),
      ));
      for (const nota of notas) {
        if (nota.vinculoPrestacao) {
          const { colaboradorId } = nota.vinculoPrestacao;
          identificados.add(colaboradorId);
          registrarArquivo(associacao, colaboradorId, competencia, nota);
          continue;
        }
        const preparada = prepararNota(nota);
        const correspondencias = perfis.filter(perfil => correspondeAoPerfil(preparada, perfil));
        for (const perfil of correspondencias) identificados.add(perfil.id);
        if (correspondencias.length === 1) registrarArquivo(associacao, correspondencias[0].id, competencia, nota);
        if (!correspondencias.length) notasGenericasDisponiveis++;
      }

      const semIdentificacao = ativos.filter(usuario => !identificados.has(usuario.id));
      if (notasGenericasDisponiveis >= semIdentificacao.length) continue;
      for (const usuario of semIdentificacao) {
        if (filtro?.colaboradorId !== undefined && usuario.id !== filtro.colaboradorId) continue;
        pendentes.push({id:usuario.id,nomeCompleto:usuario.nomeCompleto,cargo:usuario.cargo,email:usuario.email,associacao,competencia});
      }
    }
  }
  return { pendentes, arquivosIdentificados };
}

export function listarNotasServicoPendentes(...args: Parameters<typeof avaliarNotasServico>) {
  return avaliarNotasServico(...args).pendentes;
}
