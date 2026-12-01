"use client";

import { useState } from "react";

const opcoes = [
  { valor: "todos", rotulo: "Todos" },
  { valor: "em-dia", rotulo: "Em dia" },
  { valor: "pendentes", rotulo: "Pendentes" },
] as const;

type Situacao = (typeof opcoes)[number]["valor"];

export default function SituacaoPendenciasFiltro({ inicial }: { inicial: Situacao }) {
  const [situacao, setSituacao] = useState(inicial);

  return (
    <fieldset aria-label="Filtrar por situação" className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border bg-white px-3 py-2">
      <input type="hidden" name="situacaoPendencias" value={situacao}/>
      {opcoes.map(({ valor, rotulo }) => (
        <label key={valor} className="inline-flex cursor-pointer items-center gap-2 text-sm font-bold">
          <input
            type="checkbox"
            checked={situacao === valor}
            onChange={event => setSituacao(event.target.checked ? valor : "todos")}
            className="h-4 w-4 accent-emerald-700"
          />
          {rotulo}
        </label>
      ))}
    </fieldset>
  );
}
