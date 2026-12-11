#!/usr/bin/env bash
# Implantação de uma versão do Zartic 360° no servidor (ADR-011, DEVELOPER.md §7.4). Rode na raiz do checkout da tag.
#
#   deploy/deploy.sh                 versão = API_VERSION do .env da raiz
#   deploy/deploy.sh --first-install primeira vez (sem backup prévio: ainda não há dados)
#
# Passos: confere a configuração → build da imagem zartic360-api:<API_VERSION> → backup (banco + uploads) →
# migrations com o dono das tabelas → papel zartic_app → sobe a pilha → espera /health/ready → smoke test.
# Variáveis opcionais: SMOKE_URL e CURL_OPTS (repassadas ao smoke-test.sh).
# Rollback: volte API_VERSION no .env para a versão anterior e rode `compose up -d api` (as migrations são
# compatíveis com a versão anterior, ADR-002). Restaurar o backup só se a migration tiver estragado dados.
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib/common.sh"
cd "$ZARTIC_ROOT"

first_install=0
[ "${1:-}" = "--first-install" ] && first_install=1

# Configuração: arquivos de segredo existem e, no servidor (Linux), não são legíveis por outros usuários.
for f in "$ZARTIC_ENV_FILE" "$ZARTIC_API_ENV_FILE"; do
  [ -f "$f" ] || { echo "falta $f (modelos: .env.example e apps/api/.env.example)" >&2; exit 1; }
  if [ "$(uname -s)" = Linux ]; then
    mode="$(stat -c '%a' "$f")"
    case "$mode" in 600 | 400) ;; *) echo "$f com permissão $mode: use chmod 600 $f" >&2; exit 1 ;; esac
  fi
done
compose config --quiet

image="$(api_image)" || { echo "API_VERSION não definida no .env" >&2; exit 1; }
version="${image#zartic360-api:}"
log "implantação da versão $version"

compose --profile app build api

if [ "$first_install" = 0 ]; then
  log "backup antes da migration"
  status=0; "$ZARTIC_ROOT/deploy/backup.sh" || status=$?
  # 2 = backup local feito sem cópia externa: segue, já alertado.
  [ "$status" = 0 ] || [ "$status" = 2 ] || { echo "backup falhou: implantação interrompida" >&2; exit 1; }
fi

compose up -d --wait postgres redis
log "migrations"
compose run --rm migrate
"$ZARTIC_ROOT/deploy/db/provision-app-role.sh"

log "subindo api e proxy"
compose --profile app up -d --wait --remove-orphans

log "smoke test"
# SMOKE_URL: só quando o site não responde em https://$SITE_ADDRESS a partir do servidor (ex.: porta diferente de 443).
"$ZARTIC_ROOT/deploy/smoke-test.sh" ${SMOKE_URL:+"$SMOKE_URL"}
log "versão $version no ar"
