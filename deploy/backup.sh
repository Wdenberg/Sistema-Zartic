#!/usr/bin/env bash
# Backup diário do Zartic 360° (RNF-09, ADR-015): banco e arquivos no mesmo ciclo, com o mesmo carimbo.
#
#   deploy/backup.sh            (cron diário: deploy/cron/zartic360; roteiro no DEVELOPER.md §7.7)
#
# 1. pg_dump primeiro e, logo depois, a cópia do volume uploads-data. Nessa ordem, todo registro do dump tem o arquivo
#    na cópia, porque o arquivo é gravado antes da linha em process_files (exceção rara: exclusão entre os dois passos;
#    o teste de restauração confere).
# 2. A cópia dos arquivos é um tar feito num container temporário que monta o volume SOMENTE LEITURA, preservando
#    dono e permissões (node 1000:1000, 0700/0600).
# 3. SHA256SUMS dos dois artefatos; a pasta só aparece com o nome final quando está completa.
# 4. Cópia fora do servidor (BACKUP_REMOTE, rsync): só o backup novo, sem apagar nada do que já está lá.
# 5. Retenção de RETENTION_DAYS dias (padrão 14), aqui e no destino, também quando o backup falha. Os BACKUP_MIN_KEEP
#    (3) mais recentes ficam sempre.
#
# O destino precisa ter o arquivo .zartic360-backups, criado uma vez: sem ele, um NAS desmontado viraria uma pasta no
# próprio disco do servidor. BACKUP_LOCAL_ONLY=1 (usado pelo restore.sh) só faz a cópia local, sem retenção.
#
# Saída: 0 = backup completo e copiado; 1 = falhou (e alerta); 2 = backup local feito, mas sem cópia fora do servidor.
set -euo pipefail
umask 077
. "$(dirname "${BASH_SOURCE[0]}")/lib/common.sh"

BACKUP_DIR="${BACKUP_DIR:-/var/backups/zartic360}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
UPLOADS_VOLUME="${UPLOADS_VOLUME:-${COMPOSE_PROJECT_NAME}_uploads-data}"
MIN_KEEP="${BACKUP_MIN_KEEP:-3}"
# Sobra que o backup não pode consumir: o PostgreSQL para de gravar com o disco cheio.
FREE_MARGIN_MB="${BACKUP_FREE_MARGIN_MB:-1024}"
# Imagem com GNU tar. O deploy.sh a deixa no servidor.
HELPER_IMAGE="${BACKUP_HELPER_IMAGE:-node:22-slim}"

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
partial="$BACKUP_DIR/.parcial-$stamp"

prune() {
  if [ "${BACKUP_LOCAL_ONLY:-}" != 1 ]; then sh "$ZARTIC_ROOT/deploy/lib/prune-backups.sh" "$BACKUP_DIR" "$RETENTION_DAYS" "$MIN_KEEP"; fi
}
reason="erro inesperado (veja a saída do script)"
fail() { reason="$*"; exit 1; }
# EXIT, e não ERR: o ERR não dispara quando a falha acontece dentro de uma função (compose), e o backup falharia calado.
on_exit() {
  local code=$?
  trap - EXIT
  trap '' HUP INT TERM PIPE
  [ "$code" = 0 ] && return
  set +e
  notify critical "backup $stamp FALHOU: $reason"
  rm -rf "$partial"
  prune || true
  exit 1
}
trap on_exit EXIT
# Ctrl+C, queda do SSH e kill também passam pelo aviso: sem isto, o $? do EXIT vale 0 numa saída por sinal.
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

# Espaço: o último backup, com um quarto de folga, mais a sobra. Falhar aqui é melhor que encher o disco do banco.
latest="$(find "$BACKUP_DIR" -mindepth 1 -maxdepth 1 -type d -name '20*Z' | sort | tail -1)"
needed_kib=$((FREE_MARGIN_MB * 1024))
if [ -n "$latest" ]; then needed_kib=$((needed_kib + $(du -sk "$latest" | cut -f1) * 5 / 4)); fi
free_kib() { df -Pk "$BACKUP_DIR" | awk 'NR==2 {print $4}'; }
if [ "$(free_kib)" -lt "$needed_kib" ]; then prune; fi
if [ "$(free_kib)" -lt "$needed_kib" ]; then
  fail "espaço insuficiente em $BACKUP_DIR: $(($(free_kib) / 1024)) MiB livres, precisa de $((needed_kib / 1024)) MiB"
fi

mkdir "$partial"

log "backup $stamp: pg_dump"
# shellcheck disable=SC2016 # as variáveis são do contêiner: quem as expande é o sh de lá
compose exec -T postgres sh -c 'exec pg_dump --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" --format=custom --no-owner --no-privileges' \
  > "$partial/db.dump" || fail "pg_dump"
[ -s "$partial/db.dump" ] || fail "pg_dump vazio"

log "backup $stamp: volume $UPLOADS_VOLUME"
docker volume inspect "$UPLOADS_VOLUME" >/dev/null 2>&1 || fail "volume $UPLOADS_VOLUME não existe"
# Saída 1 do tar = um arquivo ou pasta mudou durante a leitura (alguém enviou uma foto): a cópia vale, porque a API grava
# num temporário e renomeia, e nenhum arquivo pronto muda. De 2 em diante é erro.
status=0
docker run --rm --network none --user 0:0 \
  -v "$UPLOADS_VOLUME:/data/uploads:ro" \
  -v "$partial:/backup" \
  "$HELPER_IMAGE" tar --numeric-owner -cpzf /backup/uploads.tar.gz -C /data uploads || status=$?
if [ "$status" = 1 ]; then log "backup $stamp: houve envio de arquivos durante a cópia (normal)"; elif [ "$status" != 0 ]; then fail "cópia dos arquivos (saída $status)"; fi

( cd "$partial" && sha256sum db.dump uploads.tar.gz > SHA256SUMS )
mv "$partial" "$BACKUP_DIR/$stamp"
log "backup $stamp: $(du -sh "$BACKUP_DIR/$stamp" | cut -f1) em $BACKUP_DIR/$stamp"

if [ "${BACKUP_LOCAL_ONLY:-}" = 1 ]; then exit 0; fi
# Daqui em diante o backup local está pronto: cada falha tem o próprio aviso.
trap - EXIT HUP INT TERM
prune || notify warning "backup $stamp feito, mas a limpeza dos antigos falhou"

if [ -z "${BACKUP_REMOTE:-}" ]; then
  notify warning "backup $stamp feito só no servidor: defina BACKUP_REMOTE para a cópia externa (RNF-09)"
  exit 2
fi

# O destino é uma pasta local (NAS montado) ou usuario@host:/caminho.
remote_host=""; remote_path="${BACKUP_REMOTE%/}"
case "$BACKUP_REMOTE" in
  /*) ;;
  *:/*) remote_host="${BACKUP_REMOTE%%:*}"; remote_path="${BACKUP_REMOTE#*:}"; remote_path="${remote_path%/}" ;;
  *) notify critical "backup $stamp feito, mas o BACKUP_REMOTE é inválido: use /caminho ou usuario@host:/caminho"; exit 1 ;;
esac
# at_destination <argumentos> < script: roda um script sh no destino.
at_destination() {
  if [ -n "$remote_host" ]; then
    # shellcheck disable=SC2029 # expandir aqui é a intenção: os argumentos vão protegidos por printf %q
    ssh -o BatchMode=yes -o ConnectTimeout=20 "$remote_host" "sh -s -- $(printf '%q ' "$@")"
  else
    sh -s -- "$@"
  fi
}
copy_failed() {
  notify critical "backup $stamp feito, mas a cópia para fora do servidor FALHOU ($BACKUP_REMOTE)"
  exit 1
}
log "backup $stamp: cópia para $BACKUP_REMOTE"
# shellcheck disable=SC2016 # o $1 é do sh do destino
at_destination "$remote_path" <<< '[ -f "$1/.zartic360-backups" ] || { echo "falta o arquivo $1/.zartic360-backups: NAS desmontado, ou destino ainda não preparado" >&2; exit 1; }' || copy_failed
# Antes da cópia: é a limpeza que abre espaço num destino cheio.
at_destination "$remote_path" "$RETENTION_DAYS" "$MIN_KEEP" < "$ZARTIC_ROOT/deploy/lib/prune-backups.sh" \
  || notify warning "a limpeza dos backups antigos em $BACKUP_REMOTE falhou"
rsync -a "$BACKUP_DIR/$stamp/" "${remote_host:+$remote_host:}$remote_path/.parcial-$stamp/" || copy_failed
# shellcheck disable=SC2016
at_destination "$remote_path" "$stamp" <<< 'mv "$1/.parcial-$2" "$1/$2"' || copy_failed
log "backup $stamp: concluído"
