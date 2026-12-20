# F05 — Contrato

## Pré-requisitos de ambiente
- F01–F03 entregues (F04 opcional: se ausente, crie ingressos pela vitrine); `./scripts/up.sh`; `WEB=http://localhost:3000`.
- Cookies `A`, `B`, `P` (seed). Evento E1 de A publicado (lotação ≥ 3).
- Ingressos em E1: `C1` confirmado (vitrine, cartão 0001), `C2` recusado (cartão 0002 ou 0004 após resposta) e `Cp` pendente (cartão 0003, usar em até 30 s). Evento E2 de B publicado com ingresso confirmado `C3`.
- Check-in: `curl -s -b A -d "code=<código>" $WEB/org/events/E1/checkin`.

## Itens verificáveis

| ID | Verificação | Resultado esperado |
|---|---|---|
| C05.1 | Página de gestão de E1 como A | seção "Check-in" com campo de código |
| C05.2 | Check-in de `C1` | "Entrada liberada"; `checked_in_at` preenchido |
| C05.3 | Check-in de `C1` de novo | "Ingresso já utilizado" |
| C05.4 | Check-in de `C2` (recusado) e de `Cp` (pendente) | "Ingresso não confirmado" |
| C05.5 | Check-in de `ZZZZZZZZ` | "Ingresso inválido para este evento" |
| C05.6 | Check-in de `C3` (evento de B) em E1 | "Ingresso inválido para este evento"; C3 continua sem check-in |
| C05.7 | Evento cancelado (via F06 se disponível, senão SQL `status='cancelled'` e ingresso `refunded`): check-in de um código desse evento | "Evento cancelado" (ou a mensagem no lugar do campo) |
| C05.8 | Precedência (teste automatizado e/ou SQL): código de outro evento num evento cancelado → inválido; evento cancelado + ingresso pendente → "Evento cancelado"; ingresso `refunded` com check-in feito, evento publicado (SQL) → "Ingresso não confirmado" | conforme ordem de R10 |
| C05.9 | Código em minúsculas (`c1` em minúsculas) de ingresso confirmado ainda não usado | aceito ("Entrada liberada") |
| C05.10 | P (participante) `POST /org/events/E1/checkin`; B idem; deslogado idem | 403; 404 "Evento não encontrado"; 302 login — nenhum `checked_in_at` alterado |
| C05.11 | Ingresso comprado pela API de parceiros (se F04 presente) ou criado via `purchaseTicket(channel='partner')` em teste, confirmado | "Entrada liberada" |
| C05.12 | `./scripts/gates.sh` | verde, com testes `f05-*` |

## Mapeamento critério → itens

| Critério (PRD) | Itens |
|---|---|
| F05-AC1 | C05.5, C05.6 |
| F05-AC2 | C05.7 |
| F05-AC3 | C05.4 |
| F05-AC4 | C05.3 |
| F05-AC5 | C05.2, C05.9 |
| F05-AC6 | C05.8 |
| XF-09 | C05.10 |
| XF-10 | C05.1, C05.6 |
| XF-11 | C05.2, C05.4, C05.11 |
| (gates) | C05.12 |
