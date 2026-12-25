#!/usr/bin/env bash
# Implantação de uma versão do Zartic 360° no servidor (ADR-011, DEVELOPER.md §7.4). Rode na raiz do checkout da tag.
#
#   deploy/deploy.sh                 versão = API_VERSION do .env da raiz
#   deploy/deploy.sh --first-install primeira vez (sem backup prévio: ainda não há dados)
#
# Passos: confere a configuração → build da imagem zartic360-api:<API_VERSION> → build do front (apps/web/dist.new) →
# backup (banco + uploads) → migrations com o dono das tabelas → papel zartic_app → sobe a pilha → espera /health/ready →
# publica o front (dist.new → dist; o anterior fica em dist.previous) → recria o proxy → smoke test.
# Variáveis opcionais: SMOKE_URL e CURL_OPTS (repassadas ao smoke-test.sh).
# Rollback: volte API_VERSION no .env para a versão anterior e rode `compose up -d api` (as migrations são
# compatíveis com a versão anterior, ADR-002); o front volta com apps/web/dist.previous (DEVELOPER.md §7.4). Restaurar o
# backup só se a migration tiver estragado dados. Voltar para antes do catálogo exige um UPDATE (DEVELOPER.md §7.4).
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

# Front (ADR-013 §2.2): build num container, sem Node no servidor. Só os arquivos estáticos saem do container, para
# dist.new; o Caddy continua servindo o dist atual até a publicação, depois da API nova no ar.
web_dist="$ZARTIC_ROOT/apps/web/dist"
log "build do front"
rm -rf "$web_dist.new"
docker build -f "$ZARTIC_ROOT/apps/web/Dockerfile" --target dist --output "type=local,dest=$web_dist.new" "$ZARTIC_ROOT"
[ -f "$web_dist.new/index.html" ] || { echo "build do front sem index.html: implantação interrompida" >&2; exit 1; }
# O Docker cria a pasta com 700, e o Caddy (cap_drop ALL) não lê pasta de outro usuário: sem isto, o front dá 403 quando
# quem implanta não é o root.
chmod -R u=rwX,go=rX "$web_dist.new"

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

log "publicando o front"
rm -rf "$web_dist.previous"
if [ -d "$web_dist" ]; then mv "$web_dist" "$web_dist.previous"; fi
mv "$web_dist.new" "$web_dist"
# O Caddy monta a pasta (bind mount) e só enxerga o dist novo quando o container é recriado.
compose --profile app up -d --wait --no-deps --force-recreate caddy

log "smoke test"
# SMOKE_URL: só quando o site não responde em https://$SITE_ADDRESS a partir do servidor (ex.: porta diferente de 443).
"$ZARTIC_ROOT/deploy/smoke-test.sh" ${SMOKE_URL:+"$SMOKE_URL"}
log "versão $version no ar"
