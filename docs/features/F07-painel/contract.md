# F07 — Contrato

## Pré-requisitos de ambiente
- F01–F03 entregues (F04/F05/F06 opcionais; na ausência, use a vitrine para comprar e SQL para check-in/cancelamento); `./scripts/up.sh` no modo padrão.
- Cookies `A`, `B`, `P` (seed) e `P2` (novo). Leitura do painel:
  `curl -s -b A $WEB/org/events/E1 | grep -o 'data-metric="[a-z]*">[^<]*'`.

## Itens verificáveis

| ID | Verificação | Resultado esperado |
|---|---|---|
| C07.1 | E1 (lotação 2, R$ 100,00) publicado, sem compras; painel | seção "Painel" com Confirmados 0, Pendentes 0, Check-ins 0, Vagas disponíveis 2, Receita R$ 0,00, Estornados 0 |
| C07.2 | Compra 0003 (pendente) | Pendentes 1, Vagas disponíveis 1 |
| C07.3 | Compra 0001 a R$ 100,00, confirma; A muda lotação para 3 e preço para R$ 150,00; compra 0001 de novo, confirma; e uma compra 0002 recusada | Confirmados 2, Receita R$ 250,00 (100 + 150), recusada não conta em nada; Vagas disponíveis = 3 − (confirmados + pendentes) |
| C07.4 | Cenário do fluxo do avaliador: 3 confirmados a 100, 100, 150 | Receita R$ 350,00 |
| C07.5 | Check-in de 1 confirmado (F05 ou SQL `checked_in_at=now()`) | Check-ins 1 e Confirmados inalterado |
| C07.6 | Evento com 1 confirmado e 1 pendente é cancelado (F06 ou SQL equivalente) | Confirmados 0, Pendentes 0, Check-ins 0, Vagas disponíveis 0, Receita R$ 0,00, Estornados 1 |
| C07.7 | Aumentar lotação de E1 (sem compras novas) | Vagas disponíveis aumenta na mesma quantidade |
| C07.8 | Compras pela API de parceiros (se F04) ou `purchaseTicket(channel='partner')` em teste | contam no painel como as da vitrine |
| C07.9 | B `GET /org/events/E1`; P idem; deslogado idem | 404 / 403 / 302, sem nenhum número do painel nem nome do evento |
| C07.10 | `./scripts/gates.sh` | verde, com testes `f07-*` |

## Mapeamento critério → itens

| Critério (PRD) | Itens |
|---|---|
| F07-AC1 | C07.1, C07.2, C07.5, C07.8 |
| F07-AC2 | C07.3, C07.4 |
| F07-AC3 | C07.6 |
| XF-15 | C07.9 |
| XF-16 | C07.3, C07.7 |
| XF-17 | C07.3, C07.4 |
| (gates) | C07.10 |
