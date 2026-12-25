# shellcheck shell=bash
# Funções comuns dos scripts de operação do Zartic 360° (B11). Carregado com `. deploy/lib/common.sh`.
#
# Configuração do servidor em deploy/ops.env (modelo: deploy/ops.env.example; não versionado, permissão 600).
# Toda variável pode vir também do ambiente, que tem precedência.

# `pwd -W` só existe no Git Bash (ensaio no Windows): devolve C:/... para o Docker do Windows. No Linux, `pwd`.
ZARTIC_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && { pwd -W 2>/dev/null || pwd; })"
export ZARTIC_ROOT

if [ -f "$ZARTIC_ROOT/deploy/ops.env" ]; then
  # Só as variáveis que o ambiente ainda não definiu.
  # `|| [ -n "$key" ]`: a última linha vale mesmo sem quebra no fim do arquivo.
  while IFS='=' read -r key value || [ -n "$key" ]; do
    case "$key" in '' | \#*) continue ;; esac
    key="${key%%[[:space:]]*}"
    # Um nome inválido derrubaria o script antes de qualquer alerta.
    if ! [[ "$key" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]]; then printf 'deploy/ops.env: linha ignorada, nome inválido: %s\n' "$key" >&2; continue; fi
    value="${value%\"}"; value="${value#\"}"
    if [ -z "${!key+x}" ]; then export "$key=$value"; fi
  done < "$ZARTIC_ROOT/deploy/ops.env"
fi

# Nome do projeto Compose: define os nomes dos volumes (<projeto>_uploads-data). Outro nome = pilha isolada.
export COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:-zartic360}"

# Arquivos de configuração: o .env da raiz (Compose) e o apps/api/.env (API). Outro caminho só para homologação ou
# para o ensaio local; nesse caso o COMPOSE_EXTRA_FILE aponta o env_file da API para ZARTIC_API_ENV_FILE.
export ZARTIC_ENV_FILE="${ZARTIC_ENV_FILE:-$ZARTIC_ROOT/.env}"
export ZARTIC_API_ENV_FILE="${ZARTIC_API_ENV_FILE:-$ZARTIC_ROOT/apps/api/.env}"

# Compose de produção, sempre com os dois arquivos (o override de desenvolvimento nunca entra).
# COMPOSE_EXTRA_FILE acrescenta um terceiro arquivo (ex.: o ensaio local da B11).
compose() {
  local files=(-f "$ZARTIC_ROOT/docker-compose.yml" -f "$ZARTIC_ROOT/deploy/compose.prod.yml")
  if [ -n "${COMPOSE_EXTRA_FILE:-}" ]; then files+=(-f "$COMPOSE_EXTRA_FILE"); fi
  docker compose --project-directory "$ZARTIC_ROOT" --env-file "$ZARTIC_ENV_FILE" "${files[@]}" "$@"
}

# Imagem da API da produção (zartic360-api:<API_VERSION>), lida da configuração do Compose.
api_image() {
  local image
  image="$(compose --profile app config --format json 2>/dev/null | sed -n 's/.*"image": *"\(zartic360-api:[^"]*\)".*/\1/p' | head -1)"
  [ -n "$image" ] || return 1
  printf '%s\n' "$image"
}

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }

json_escape() { printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' | tr '\n' ' '; }

# notify <info|warning|critical> <mensagem>
# Canal de alerta da empresa: webhook (ALERT_WEBHOOK_URL, corpo JSON com "text" e "content": Slack, Google Chat,
# Mattermost, Teams e Discord aceitam) e/ou e-mail (ALERT_EMAIL, pelo comando `mail` do servidor). Sempre registra no
# syslog/journald (`logger -t zartic360`), mesmo sem canal configurado. Nunca derruba quem chama: NOTIFY_SENT=0 diz que
# há canal configurado e nenhum aceitou o alerta, para quem puder tentar de novo.
# shellcheck disable=SC2034 # NOTIFY_SENT é lida por quem chama (disk-alert.sh)
notify() {
  local level="$1"; shift
  local accepted=0
  local message host
  host="$(hostname)"
  message="[zartic360] [$level] $host: $*"
  local priority=user.info
  case "$level" in warning) priority=user.warning ;; critical) priority=user.crit ;; esac
  if command -v logger >/dev/null 2>&1; then logger -t zartic360 -p "$priority" -- "$message" || true; fi
  printf '%s\n' "$message" >&2 || true
  if [ -n "${ALERT_WEBHOOK_URL:-}" ]; then
    local body
    body="$(printf '{"text":"%s","content":"%s"}' "$(json_escape "$message")" "$(json_escape "$message")")"
    curl -fsS -m 15 -H 'Content-Type: application/json' --data "$body" "$ALERT_WEBHOOK_URL" >/dev/null \
      && accepted=1 || printf 'falha ao enviar o alerta ao webhook\n' >&2
  fi
  if [ -n "${ALERT_EMAIL:-}" ]; then
    printf '%s\n' "$message" | mail -s "[zartic360] $level" "$ALERT_EMAIL" \
      && accepted=1 || printf 'falha ao enviar o alerta por e-mail\n' >&2
  fi
  NOTIFY_SENT=1
  if [ "$accepted" = 0 ] && [ -n "${ALERT_WEBHOOK_URL:-}${ALERT_EMAIL:-}" ]; then NOTIFY_SENT=0; fi
  return 0
}
