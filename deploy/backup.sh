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
# 4. Retenção de RETENTION_DAYS dias (padrão 14) e cópia fora do servidor (BACKUP_REMOTE, rsync).
#
# Saída: 0 = backup completo e copiado; 1 = falhou (e alerta); 2 = backup local feito, mas sem cópia fora do servidor.
set -euo pipefail
umask 077
. "$(dirname "${BASH_SOURCE[0]}")/lib/common.sh"

BACKUP_DIR="${BACKUP_DIR:-/var/backups/zartic360}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
UPLOADS_VOLUME="${UPLOADS_VOLUME:-${COMPOSE_PROJECT_NAME}_uploads-data}"
# Imagem com GNU tar. A base da API (node:22-slim) já está no servidor depois do build.
HELPER_IMAGE="${BACKUP_HELPER_IMAGE:-node:22-slim}"

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
partial="$BACKUP_DIR/.parcial-$stamp"

fail() {
  notify critical "backup $stamp FALHOU: $*"
  rm -rf "$partial"
  exit 1
}
trap 'fail "erro na linha $LINENO"' ERR

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"
mkdir "$partial"

log "backup $stamp: pg_dump"
# shellcheck disable=SC2016 # as variáveis são do contêiner: quem as expande é o sh de lá
compose exec -T postgres sh -c 'exec pg_dump --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" --format=custom --no-owner --no-privileges' \
  > "$partial/db.dump"
[ -s "$partial/db.dump" ] || fail "pg_dump vazio"

log "backup $stamp: volume $UPLOADS_VOLUME"
docker volume inspect "$UPLOADS_VOLUME" >/dev/null 2>&1 || fail "volume $UPLOADS_VOLUME não existe"
docker run --rm --network none --user 0:0 \
  -v "$UPLOADS_VOLUME:/data/uploads:ro" \
  -v "$partial:/backup" \
  "$HELPER_IMAGE" tar --numeric-owner -cpzf /backup/uploads.tar.gz -C /data uploads

( cd "$partial" && sha256sum db.dump uploads.tar.gz > SHA256SUMS )
mv "$partial" "$BACKUP_DIR/$stamp"
log "backup $stamp: $(du -sh "$BACKUP_DIR/$stamp" | cut -f1) em $BACKUP_DIR/$stamp"

# Retenção: pastas de backup (nome = carimbo UTC) mais velhas que RETENTION_DAYS dias.
find "$BACKUP_DIR" -mindepth 1 -maxdepth 1 -type d -name '20[0-9][0-9][01][0-9][0-3][0-9]T*Z' \
  -mmin "+$((RETENTION_DAYS * 24 * 60))" -print -exec rm -rf {} +
# Restos de execuções interrompidas.
find "$BACKUP_DIR" -mindepth 1 -maxdepth 1 -type d -name '.parcial-*' -mmin +1440 -exec rm -rf {} +

trap - ERR
if [ -z "${BACKUP_REMOTE:-}" ]; then
  notify warning "backup $stamp feito só no servidor: defina BACKUP_REMOTE para a cópia externa (RNF-09)"
  exit 2
fi
log "backup $stamp: cópia para $BACKUP_REMOTE"
# --delete: o destino espelha a retenção local (14 dias).
if ! rsync -a --delete --exclude '.parcial-*' "$BACKUP_DIR/" "$BACKUP_REMOTE"; then
  notify critical "backup $stamp feito, mas a cópia para fora do servidor FALHOU ($BACKUP_REMOTE)"
  exit 1
fi
log "backup $stamp: concluído"
