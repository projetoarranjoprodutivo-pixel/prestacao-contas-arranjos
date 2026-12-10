import { Megaphone, ShieldCheck } from "lucide-react";
import AuthForm from "../auth-form";

export default async function EntrarAdministracao({searchParams}: {searchParams: Promise<{destino?: string}>}) {
  const { destino } = await searchParams;
  const comunicacao = destino === "comunicacao";
  const Icone = comunicacao ? Megaphone : ShieldCheck;
  const returnTo = comunicacao ? "/admin?aba=imprensa" : destino === "transparencia" ? "/transparencia" : "/admin";

  return <main className="grid min-h-screen place-items-center bg-slate-100 p-5">
    <section className="w-full max-w-md rounded-2xl bg-white p-7 shadow-lg">
      <div className="flex items-center gap-3">
        <span className="grid h-11 w-11 place-items-center rounded-xl bg-blue-100 text-blue-800"><Icone className="h-6 w-6"/></span>
        <div><p className="font-black text-blue-800">ARRANJOS PRODUTIVOS</p><p className="text-sm text-slate-500">{comunicacao ? "ACESSO À ÁREA DE COMUNICAÇÃO" : "ACESSO RESTRITO À ADMINISTRAÇÃO"}</p></div>
      </div>
      <h1 className="mt-5 text-3xl font-bold">{comunicacao ? "ENTRAR NA COMUNICAÇÃO" : "ENTRAR NA ADMINISTRAÇÃO"}</h1>
      <p className="mt-2 text-sm text-slate-600">{comunicacao ? "UTILIZE O E-MAIL E A SENHA DO SEU USUÁRIO." : "UTILIZE O E-MAIL E A SENHA DO USUÁRIO ADMINISTRATIVO."}</p>
      <AuthForm modo="entrar" returnTo={returnTo}/>
      <a href="/" className="mt-5 block text-center text-sm font-bold text-blue-800">VOLTAR À PÁGINA INICIAL</a>
    </section>
  </main>;
}
