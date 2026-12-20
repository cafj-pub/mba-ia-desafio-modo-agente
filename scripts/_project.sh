# Funções compartilhadas pelos scripts (carregado via "source").
# Nome base do projeto Compose: COMPOSE_PROJECT_NAME do ambiente ou o nome da pasta,
# normalizado como o Compose faz (minúsculas; só [a-z0-9_-]).
catraca_project_base() {
  local raw="${COMPOSE_PROJECT_NAME:-$(basename "$PWD")}"
  printf '%s' "$raw" | tr '[:upper:]' '[:lower:]' | tr -cd 'a-z0-9_-'
}

catraca_gates_project() {
  printf '%s-gates' "$(catraca_project_base)"
}
