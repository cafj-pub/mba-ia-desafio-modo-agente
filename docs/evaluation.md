# Protocolo de avaliação

Quem implementou uma feature **não** a avalia. O avaliador é um agente novo, de contexto vazio (subagente novo do Claude Code ou outra sessão), que recebe apenas: este arquivo, o `AGENTS.md`, o PRD e a pasta da feature. Ele não lê o histórico da sessão do implementador.

## Regras
1. Avalie o commit indicado (`git rev-parse HEAD` na branch/worktree avaliada) com o ambiente subido por `./scripts/up.sh` no modo padrão (sem reduzir `GATEWAY_DELAY_SCALE`).
2. Exercite **cada item** do `contract.md` por comando ou efeito observável. Não aceite "o teste automatizado cobre" sem rodá-lo e mostrar a saída, exceto quando o item diz explicitamente que é verificado por teste.
3. Veredito por item: `APROVADO` ou `REPROVADO`, com evidência (comando + trecho da saída, resposta HTTP, consulta SQL).
4. O relatório é um arquivo **novo** em `reports/eval-NN-AAAAMMDD.md` (NN sequencial). Nunca edite um relatório já commitado; uma reavaliação gera `eval-(NN+1)-…`.
5. O avaliador não corrige código. Itens reprovados voltam para o implementador.
6. Ao terminar, derrube o ambiente (`./scripts/down.sh`).

## Template
```markdown
# Avaliação FNN — eval-NN

- Data: AAAA-MM-DD HH:MM (fuso)
- Commit avaliado: <sha completo> (branch <nome>)
- Ferramenta / modelo: <ex.: Claude Code, subagente de contexto novo / claude-opus-5-5>
- Avaliador isolado do implementador: <como>
- Veredito geral: APROVADO | REPROVADO (n de m itens)

## Itens
### CNN.1 — <título> — APROVADO
Comando:
    <comando>
Evidência:
    <saída relevante>
...

## Mapeamento PRD → veredito
| Critério | Itens | Veredito |
```
