#!/usr/bin/env bash
# Sobe o produto (build + migrações + seed). Respeita WEB_PORT e COMPOSE_PROJECT_NAME.
set -euo pipefail
cd "$(dirname "$0")/.."

docker compose up -d --build --wait app

echo "Catraca no ar em http://localhost:${WEB_PORT:-3000}"
