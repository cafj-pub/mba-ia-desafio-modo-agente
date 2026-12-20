#!/usr/bin/env bash
# Derruba os containers do app e dos gates. Mantém o volume do banco (dbdata).
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/_project.sh

GATES_PROJECT="$(catraca_gates_project)"

docker compose down --remove-orphans
docker compose -p "$GATES_PROJECT" --profile gates down -v --remove-orphans

echo "Catraca encerrada."
