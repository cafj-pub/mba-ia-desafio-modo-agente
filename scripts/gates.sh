#!/usr/bin/env bash
# Gates: typecheck + testes num projeto Compose separado, com Postgres efêmero próprio.
# Sempre remove o projeto de gates ao final (sucesso, falha ou interrupção) e
# repassa o código de saída dos testes.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/_project.sh

GATES_PROJECT="$(catraca_gates_project)"

cleanup() {
  docker compose -p "$GATES_PROJECT" --profile gates down -v --remove-orphans >/dev/null 2>&1 || true
}
trap cleanup EXIT
trap 'exit 130' INT TERM

status=0
docker compose -p "$GATES_PROJECT" --profile gates run --rm --build gates || status=$?

if [ "$status" -eq 0 ]; then
  echo "Gates: OK"
else
  echo "Gates: FALHOU (código $status)" >&2
fi
exit "$status"
