#!/usr/bin/env bash
# Restaura um backup EM PRODUÇÃO: banco e arquivos voltam ao momento do backup, e o que veio depois se perde
# (DEVELOPER.md §7.7). Para só testar um backup, use deploy/restore-test.sh, que não toca a produção.
#
#   deploy/restore.sh <pasta do backup>
#
# Antes de rodar, deixe no .env da raiz a API_VERSION que deve subir. Se uma migration estragou os dados, volte para a
# versão anterior: a versão do .env aplica as migrations dela sobre o banco restaurado.
#
# 1. Confere o backup e a imagem, e pede confirmação.
# 2. Para a API e guarda uma cópia do estado atual (backup.sh, sem apagar nenhum backup antigo).
# 3. Banco: esvazia o schema e restaura numa ÚNICA transação. Se falhar, o banco fica como estava. Esvaziar antes é
#    necessário: tabelas criadas depois do backup impediriam apagar as antigas (pg_restore --clean falha no meio).
# 4. Arquivos, migrations da versão do .env, papel zartic_app, cache e sessões (todos entram de novo).
# 5. Sobe a API e espera ficar saudável.
#
# RESTORE_CONFIRM=<nome da pasta> dispensa a pergunta. RESTORE_SKIP_COPY=1 pula a cópia do estado atual (banco já
# perdido ou disco cheio): nesse caso não há volta.
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib/common.sh"

src="${1:?uso: deploy/restore.sh <pasta do backup>}"
src="$(cd "$src" && pwd)"
name="$(basename "$src")"
UPLOADS_VOLUME="${UPLOADS_VOLUME:-${COMPOSE_PROJECT_NAME}_uploads-data}"
HELPER_IMAGE="${BACKUP_HELPER_IMAGE:-node:22-slim}"

die() { echo "$*" >&2; exit 1; }

for file in db.dump uploads.tar.gz SHA256SUMS; do [ -f "$src/$file" ] || die "falta $file em $src"; done
( cd "$src" && sha256sum --check --quiet SHA256SUMS ) || die "SHA256SUMS não confere: backup corrompido"
image="$(api_image)" || die "API_VERSION não definida no .env"
docker image inspect "$image" >/dev/null 2>&1 || die "a imagem $image não existe neste servidor: confira a API_VERSION do .env"
docker volume inspect "$UPLOADS_VOLUME" >/dev/null 2>&1 || die "volume $UPLOADS_VOLUME não existe"
# Baixa antes de parar qualquer coisa.
docker image inspect "$HELPER_IMAGE" >/dev/null 2>&1 || docker pull "$HELPER_IMAGE" >/dev/null

cat >&2 <<AVISO

RESTAURAÇÃO EM PRODUÇÃO
  projeto:        $COMPOSE_PROJECT_NAME
  backup:         $name (o horário é UTC)
  versão da API:  $image

O banco e os arquivos voltam ao momento do backup. Tudo o que foi feito depois se perde, e todos precisam entrar de novo.
Se uma migration estragou os dados, a versão acima precisa ser a ANTERIOR a ela. Se não for, cancele e corrija o .env.

AVISO
if [ "${RESTORE_CONFIRM:-}" != "$name" ]; then
  printf 'Para continuar, digite o nome da pasta do backup (%s): ' "$name" >&2
  read -r answer || answer=""
  [ "$answer" = "$name" ] || die "cancelado: nada foi alterado"
fi

stage="preparação"
# EXIT, e não ERR: o ERR não dispara quando a falha acontece dentro de uma função (compose).
trap '[ $? = 0 ] || notify critical "restauração do backup $name PAROU em: $stage. Confira se a API está no ar e veja o DEVELOPER.md §7.7"' EXIT

compose up -d --wait postgres redis
compose --profile app stop api

if [ "${RESTORE_SKIP_COPY:-}" = 1 ]; then
  log "cópia do estado atual: pulada (RESTORE_SKIP_COPY=1)"
else
  stage="cópia do estado atual (nada foi alterado)"
  log "cópia do estado atual"
  BACKUP_LOCAL_ONLY=1 "$ZARTIC_ROOT/deploy/backup.sh"
fi

stage="banco (nada foi alterado: a transação foi desfeita)"
log "banco"
# O COMMIT só sai se o pg_restore terminou bem, e "restaurado" só depois do COMMIT. A saída do psql não basta: com o
# pg_restore interrompido no meio de uma tabela, ele desfaz tudo e termina com 0.
# shellcheck disable=SC2016 # as variáveis são do contêiner: quem as expande é o sh de lá
result="$(compose exec -T postgres sh -c '
  { echo "SET client_min_messages = warning; BEGIN; DROP SCHEMA public CASCADE; CREATE SCHEMA public AUTHORIZATION pg_database_owner;"
    if pg_restore --no-owner --no-privileges --file=-; then echo "COMMIT;"; printf "%s\n" "\\echo restaurado"; fi
  } | psql -X -q -o /dev/null -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB"' < "$src/db.dump")"
[ "$result" = restaurado ] || die "o banco não foi restaurado"

stage="arquivos (o banco já foi restaurado: rode de novo com RESTORE_SKIP_COPY=1)"
log "arquivos"
docker run --rm --network none --user 0:0 -v "$UPLOADS_VOLUME:/data/uploads" -v "$src:/backup:ro" "$HELPER_IMAGE" \
  sh -c 'find /data/uploads -mindepth 1 -delete && tar --numeric-owner -xpzf /backup/uploads.tar.gz -C /data'

stage="migrations e papel do banco (banco e arquivos já foram restaurados)"
log "migrations de $image"
compose run --rm migrate
"$ZARTIC_ROOT/deploy/db/provision-app-role.sh"

stage="sessões e cache (banco e arquivos já foram restaurados)"
log "sessões e cache"
# O backup traz de volta sessões encerradas depois dele.
# shellcheck disable=SC2016
compose exec -T postgres sh -c 'psql -X -q -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB"' \
  <<< "UPDATE refresh_tokens SET revoked_at = now(), revoked_reason = 'restored' WHERE revoked_at IS NULL;"
# Relatórios e permissões guardados são do banco de antes. Ficam só as marcas de sessão revogada e o limite de requisições.
compose exec -T redis sh -c 'redis-cli --scan --pattern "zartic360:*" | grep -v -e ":session-revoked:" -e ":rl:" | xargs -r -n 200 redis-cli DEL >/dev/null'

stage="subida da API (banco e arquivos já foram restaurados)"
log "subindo a API"
compose --profile app up -d --wait api
notify info "backup $name restaurado em produção com $image"
cat >&2 <<FIM

Confira antes de liberar o uso:
  - entre no sistema e abra um cliente, um processo com anexo e um projeto com foto;
  - usuários suspensos e permissões mudadas depois do backup voltaram ao que eram: refaça na Administração;
  - se a API_VERSION voltou, volte também o front (DEVELOPER.md §7.4, Rollback).
FIM
