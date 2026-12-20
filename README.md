# Catraca

MVP de venda de ingressos para eventos pequenos, construído em modo agente (SDD). Em construção — veja [AGENTS.md](AGENTS.md) e [docs/prd.md](docs/prd.md).

## Rodando

Só é preciso Docker (com Compose v2):

```bash
./scripts/up.sh      # build + migrações + seed → http://localhost:3000
./scripts/gates.sh   # typecheck + testes (Postgres efêmero próprio)
./scripts/down.sh    # derruba tudo (mantém o volume do banco)
```

## Contas da seed (fictícias, só para desenvolvimento)

| Papel | E-mail | Senha |
|---|---|---|
| Organizador A | `organizador.a@catraca.test` | `catraca123` |
| Organizador B | `organizador.b@catraca.test` | `catraca123` |
| Participante | `participante@catraca.test` | `catraca123` |
