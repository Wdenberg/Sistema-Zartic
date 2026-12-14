#!/usr/bin/env bash
# Alerta de disco do Zartic 360° (B11, ADR-015): espaço livre de onde moram os volumes Docker (uploads-data,
# postgres-data) e os backups. Aviso a partir de DISK_WARN_PERCENT (80) e crítico a partir de DISK_CRIT_PERCENT (90).
#
#   deploy/disk-alert.sh       (cron a cada 15 min: deploy/cron/zartic360)
#
# Alerta só quando o nível muda (ok → aviso → crítico e a volta ao normal), e repete o crítico a cada
# DISK_CRIT_REPEAT_HOURS (6 h). Uma vez por dia registra o uso em $STATE_DIR/disk-usage.csv: é a base do
# "crescimento observado" do DEVELOPER.md §7.8. Volume de arquivos acima da capacidade do servidor é gatilho para
# mudar para S3 (ADR-015, DEVELOPER.md §7.5).
#
# Saída: 0 = tudo abaixo do aviso; 1 = algum disco em aviso; 2 = algum disco crítico.
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib/common.sh"

WARN="${DISK_WARN_PERCENT:-80}"
CRIT="${DISK_CRIT_PERCENT:-90}"
REPEAT_HOURS="${DISK_CRIT_REPEAT_HOURS:-6}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/zartic360}"
STATE_DIR="${STATE_DIR:-/var/lib/zartic360-ops}"
mkdir -p "$STATE_DIR"

HELPER_IMAGE="${BACKUP_HELPER_IMAGE:-node:22-slim}"
today="$(date -u +%Y-%m-%d)"
worst=0
declare -A seen=()

# Compara o uso com os limites e alerta só na mudança de nível (ou repete o crítico). key = sistema de arquivos.
check() {
  local key="$1" label="$2" size="$3" used="$4" pct="$5"
  [ -n "${seen[$key]:-}" ] && return 0
  seen[$key]=1
  local level=ok code=0
  if [ "$pct" -ge "$CRIT" ]; then level=critical; code=2; elif [ "$pct" -ge "$WARN" ]; then level=warning; code=1; fi
  [ "$code" -gt "$worst" ] && worst=$code
  local state previous last now message
  state="$STATE_DIR/disk-$(printf '%s' "$key" | tr -c 'A-Za-z0-9_-' '_').state"
  previous="$(cut -d' ' -f1 "$state" 2>/dev/null || echo ok)"
  last="$(cut -d' ' -f2 "$state" 2>/dev/null || echo 0)"
  now="$(date -u +%s)"
  message="disco $label em ${pct}% (aviso ${WARN}%, crítico ${CRIT}%; $((used / 1024 / 1024)) de $((size / 1024 / 1024)) GiB)"
  if [ "$level" != "$previous" ]; then
    if [ "$level" = ok ]; then notify info "$message: voltou ao normal"; else notify "$level" "$message"; fi
    echo "$level $now" > "$state"
  elif [ "$level" = critical ] && [ $((now - last)) -ge $((REPEAT_HOURS * 3600)) ]; then
    notify critical "$message (continua)"
    echo "$level $now" > "$state"
  fi
}

# 1) Volumes uploads-data e postgres-data, medidos de dentro de um container que os monta só leitura: vê o disco
#    onde o Docker guarda os volumes sem exigir root nem o caminho interno do Docker (vale também no Docker Desktop).
volumes=(); mounts=()
for v in uploads-data postgres-data; do
  name="${COMPOSE_PROJECT_NAME}_$v"
  if docker volume inspect "$name" >/dev/null 2>&1; then volumes+=("$v"); mounts+=(-v "$name:/vol/$v:ro"); fi
done
declare -A vol_kib=()
docker_fs=""
if [ "${#volumes[@]}" -gt 0 ]; then
  # Uma linha "df <fs> <total> <usado> <pct>" do disco dos volumes e uma "du <volume> <KiB>" por volume.
  measures="$(docker run --rm --network none --user 0:0 "${mounts[@]}" "$HELPER_IMAGE" sh -c '
    df -Pk "/vol/$1" | awk "NR==2 {print \"df\", \$1, \$2, \$3, \$5}"
    for v in "$@"; do echo "du $v $(du -sk "/vol/$v" | cut -f1)"; done' sh "${volumes[@]}")"
  while read -r kind a b c d; do
    case "$kind" in
      df) docker_fs="$b $c"; check "docker-volumes" "dos volumes Docker" "$b" "$c" "${d%\%}" ;;
      du) vol_kib[$a]="$b" ;;
    esac
  done <<< "$measures"
fi

# 2) Discos do host: backups e caminhos extras.
paths=("$BACKUP_DIR")
for extra in ${DISK_ALERT_EXTRA_PATHS:-}; do paths+=("$extra"); done
for path in "${paths[@]}"; do
  [ -e "$path" ] || continue
  # df -P: tamanho e uso em blocos de 1 KiB, uma linha por sistema de arquivos.
  read -r _ size used _ pct mount < <(df -Pk "$path" | awk 'NR==2 {print $1, $2, $3, $4, $5, $6}')
  check "host$mount" "$mount" "$size" "$used" "${pct%\%}"
done

# Crescimento: uma linha por dia com o uso do disco dos volumes, de cada volume e dos backups (KiB).
csv="$STATE_DIR/disk-usage.csv"
[ -f "$csv" ] || echo "data,disco_docker_total_kib,disco_docker_usado_kib,uploads_kib,postgres_kib,backups_kib" > "$csv"
if ! grep -q "^$today," "$csv"; then
  read -r dsize dused <<< "${docker_fs:- }"
  backups_kib=""
  [ -d "$BACKUP_DIR" ] && backups_kib="$(du -sk "$BACKUP_DIR" 2>/dev/null | cut -f1 || true)"
  echo "$today,${dsize:-},${dused:-},${vol_kib[uploads-data]:-},${vol_kib[postgres-data]:-},$backups_kib" >> "$csv"
fi

exit "$worst"
