#!/usr/bin/env bash
# Prova de lotação (F04-AC6, R07): dispara N compras simultâneas pela API de parceiros
# e imprime a contagem por status HTTP (esperado em lotação 5 e N=30: "5 202" e "25 409").
#
#   ./scripts/burst.sh <eventId> [n=30]
# Variáveis: API (padrão http://localhost:${WEB_PORT:-3000}), KEY (padrão catraca-parceiro-dev),
#            CARD (padrão 4000000000000001).
set -euo pipefail

if [ $# -lt 1 ]; then
  echo "uso: $0 <eventId> [n=30]" >&2
  exit 2
fi

EVENT_ID="$1"
N="${2:-30}"
API="${API:-http://localhost:${WEB_PORT:-3000}}"
KEY="${KEY:-catraca-parceiro-dev}"
CARD="${CARD:-4000000000000001}"
export EVENT_ID API KEY CARD

seq 1 "$N" | xargs -P "$N" -I{} sh -c '
  curl -s -o /dev/null -w "%{http_code}\n" -X POST \
    -H "X-Api-Key: $KEY" -H "Content-Type: application/json" \
    -d "{\"buyerEmail\":\"burst{}@example.com\",\"cardNumber\":\"$CARD\"}" \
    "$API/api/partner/events/$EVENT_ID/purchases"
' | sort | uniq -c
