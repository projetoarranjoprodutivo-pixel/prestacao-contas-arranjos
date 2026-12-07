import { env } from "cloudflare:workers";
import { excluirAgricultor, gravarAgricultor, gruposAgricultores, listarAgricultores } from "@/db/agricultores";
import { getAdminUser } from "@/lib/admin";
import { chaveMunicipio } from "@/lib/associacoes-municipios";
import { normalizarNomeAssociacao } from "@/lib/nome-associacao";
import { z } from "zod";

export const runtime = "edge";

const campos = z.object({
  nome: z.string().trim().min(1).max(200),
  associacao: z.string().trim().min(1).max(200),
  municipio: z.string().trim().min(1).max(150),
  celular: z.string().trim().max(30).refine(valor => {
    if (!valor) return true;
    const digitos = valor.replace(/\D/g, "").length;
    return /^\+?[\d ().-]+$/.test(valor) && digitos >= 8 && digitos <= 15;
  }).optional(),
});
const camposInclusao = campos.extend({ id: z.string().uuid(), revisao: z.literal(0) });
const camposEdicao = campos.extend({
  id: z.string().min(1).max(500),
  revisao: z.number().int().nonnegative(),
});

async function salvar(request: Request, editar: boolean) {
  if (!await getAdminUser()) return Response.json({ message: "Acesso restrito." }, { status: 403 });

  const corpo: unknown = await request.json().catch(() => null);
  const dados = (editar ? camposEdicao : camposInclusao).safeParse(corpo);
  if (!dados.success) {
    const celularInvalido = dados.error.issues.some(item => item.path[0] === "celular");
    return Response.json({ message: celularInvalido
      ? "Informe um celular válido ou deixe o campo em branco."
      : "Informe o nome, a associação e o município." }, { status: 400 });
  }

  const lista = await listarAgricultores();
  const grupos = await gruposAgricultores(lista);
  const associacao = normalizarNomeAssociacao(dados.data.associacao);
  const municipio = grupos.find(item => item.associacao === associacao)?.municipios
    .find(item => chaveMunicipio(item) === chaveMunicipio(dados.data.municipio));
  if (!municipio) {
    return Response.json({ message: "Selecione um município da associação." }, { status: 400 });
  }

  const { nome, id, revisao, celular } = dados.data;
  const salvo = await gravarAgricultor({ nome, associacao, municipio, celular }, { id, revisao, editar });
  if (!salvo) {
    return Response.json({ message: "O cadastro foi alterado. Feche o formulário, atualize a página e tente novamente." }, { status: 409 });
  }
  return Response.json({ ok: true }, { status: editar ? 200 : 201 });
}

export function POST(request: Request) {
  return salvar(request, false);
}

export function PATCH(request: Request) {
  return salvar(request, true);
}

export async function DELETE(request: Request) {
  if (!await getAdminUser()) return Response.json({ message: "Acesso restrito." }, { status: 403 });

  const corpo: unknown = await request.json().catch(() => null);
  const dados = camposEdicao.pick({ id: true, revisao: true }).safeParse(corpo);
  if (!dados.success) {
    return Response.json({ message: "Cadastro inválido." }, { status: 400 });
  }

  const { id, revisao } = dados.data;
  if (!await excluirAgricultor(id, revisao)) {
    return Response.json({ message: "O cadastro foi alterado ou já foi excluído. Atualize a página." }, { status: 409 });
  }
  return Response.json({ ok: true });
}

const loteCelulares = z.array(campos.extend({
  celular: z.string().regex(/^\(\d{2}\) 9\d{4}-\d{4}$/),
})).min(1).max(40);

export async function PUT(request: Request) {
  if (!await getAdminUser()) return Response.json({message:"Acesso restrito."}, {status:403});
  const dados = loteCelulares.safeParse(await request.json().catch(() => null));
  if (!dados.success) return Response.json({message:"Lote de celulares inválido."}, {status:400});
  const chave = (r: {nome:string; associacao:string; municipio:string}) =>
    JSON.stringify([r.nome, r.associacao, r.municipio].map(chaveMunicipio));
  const registros = await listarAgricultores();
  const indice = new Map<string, (typeof registros)[number] | null>();
  for (const r of registros) {
    const k = chave(r);
    indice.set(k, indice.has(k) ? null : r);
  }
  const db = env.DB;
  if (!db) return Response.json({message:"Banco indisponível."},{status:503});
  const comandos = [];
  let existentes = 0;
  let pendentes = 0;
  for (const linha of dados.data) {
    const r = indice.get(chave(linha));
    if (!r) { pendentes++; continue; }
    if (r.celular.trim()) { existentes++; continue; }
    comandos.push(r.revisao === 0
      ? db.prepare("INSERT INTO cadastro_agricultores (id,nome,associacao,municipio,revisao,celular) VALUES (?,?,?,?,1,?) ON CONFLICT(id) DO NOTHING").bind(r.id,r.nome,r.associacao,r.municipio,linha.celular)
      : db.prepare("UPDATE cadastro_agricultores SET celular=?, revisao=revisao+1 WHERE id=? AND revisao=? AND excluido=0 AND trim(celular)=''").bind(linha.celular,r.id,r.revisao));
  }
  const resultados = comandos.length ? await db.batch(comandos) : [];
  const salvos = resultados.reduce((n,r) => n+r.meta.changes,0);
  return Response.json({salvos,existentes,pendentes:pendentes+comandos.length-salvos});
}
