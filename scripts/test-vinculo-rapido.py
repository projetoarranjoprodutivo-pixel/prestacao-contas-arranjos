import re
import sqlite3
from pathlib import Path

# Executa a instrução SQL usada pela rota, com dados sintéticos.
source = Path("app/api/admin/conferencia-extratos/vinculos/route.ts").read_text()
table = re.search(r"const tabela = `(.*?)`;", source, re.S)[1]
write = re.search(r"const gravacao = await banco.prepare\(`(.*?)`\)", source, re.S)[1]
db = sqlite3.connect(":memory:")
db.execute(table)
def link(item, note, amount=100, limit=100, quick=True):
    return db.execute(write, ("grupo", "extrato", item, note, amount, limit, amount,
                              "grupo", note, "extrato", item, int(quick))).rowcount

assert link("1", "n1") == 1
assert link("1", "n2") == 0, "não sobrescrever na outra aba"
assert link("2", "n1") == 0, "não vincular o mesmo documento a outra saída"
assert db.execute("select lancamento, nota from vinculos_extrato_nota").fetchall() == [("1", "n1")]
assert link("1", "n2", quick=False) == 1, "edição manual deve continuar possível"
assert link("2", "n1", amount=30, quick=False) == 1
assert link("3", "n1") == 0, "não vincular sugestão com parte do saldo já utilizada"
assert link("3", "n1", amount=70, quick=False) == 1, "vínculo manual parcial deve continuar possível"
print("OK: guarda atômica do vínculo rápido e compatibilidade manual.")
