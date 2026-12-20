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

## API de parceiros

JSON em `/api/partner`, autenticada pelo header `X-Api-Key`. Chave de desenvolvimento (fictícia, configurável por `PARTNER_API_KEY`): `catraca-parceiro-dev`.

```bash
KEY=catraca-parceiro-dev API=http://localhost:3000
curl -s -H "X-Api-Key: $KEY" $API/api/partner/events
curl -s -X POST -H "X-Api-Key: $KEY" -H 'Content-Type: application/json' \
  -d '{"buyerEmail":"p@example.com","cardNumber":"4000000000000001"}' $API/api/partner/events/<eventId>/purchases
curl -s -H "X-Api-Key: $KEY" $API/api/partner/tickets/<ticketId>
./scripts/burst.sh <eventId> 30   # 30 compras simultâneas; imprime a contagem por status HTTP
```
