#!/usr/bin/env bash
# Cria ou atualiza o papel de aplicação zartic_app (B11, deploy/db/app-role.sql) e define a senha dele a partir de
# POSTGRES_APP_PASSWORD (.env da raiz). Idempotente: rode na instalação e depois de TODA migration (o deploy.sh faz isso).
#
#   deploy/db/provision-app-role.sh
#
# Roda dentro do container do PostgreSQL, como o dono das tabelas (POSTGRES_USER). A senha passa por variável de
# ambiente do container (psql \getenv), nunca pela linha de comando nem por arquivo.
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/../lib/common.sh"

# shellcheck disable=SC2016 # as variáveis são do contêiner: quem as expande é o sh de lá
psql_owner() { compose exec -T postgres sh -c 'exec psql -X -q -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB"'; }

psql_owner < "$ZARTIC_ROOT/deploy/db/app-role.sql"
psql_owner <<'SQL'
\getenv app_password POSTGRES_APP_PASSWORD
\if :{?app_password}
SELECT format('ALTER ROLE zartic_app LOGIN PASSWORD %L', :'app_password') \gexec
\else
\warn 'POSTGRES_APP_PASSWORD ausente no container do PostgreSQL: confira o .env da raiz e o deploy/compose.prod.yml.'
SELECT 1/0;
\endif
SQL
log "papel zartic_app provisionado (privilégios e senha)"
