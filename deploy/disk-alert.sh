#!/usr/bin/env bash
# Alerta de disco do Zartic 360° (B11, ADR-015): espaço livre de onde moram os volumes Docker (uploads-data,
# postgres-data) e os backups. Aviso a partir de DISK_WARN_PERCENT (80) e crítico a partir de DISK_CRIT_PERCENT (90).
#
#   deploy/disk-alert.sh       (cron a cada 15 min: deploy/cron/zartic360)
#
# Alerta só quando o nível muda (ok → aviso → crítico e a volta ao normal), e repete o crítico a cada
# DISK_CRIT_REPEAT_HOURS (6 h). Se o canal recusar o alerta, tenta de novo na próxima rodada. Avisa também quando não
# consegue medir os volumes e quando o último backup completo tem mais de BACKUP_MAX_AGE_HOURS (26 h). Uma vez por dia registra o uso em $STATE_DIR/disk-usage.csv: é a base do
# "crescimento observado" do DEVELOPER.md §7.8. Volume de arquivos acima da capacidade do servidor é gatilho para
# mudar para S3 (ADR-015, DEVELOPER.md §7.5).
#
# Saída: 0 = tudo certo; 1 = algum aviso; 2 = algum crítico.
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib/common.sh"

WARN="${DISK_WARN_PERCENT:-80}"
CRIT="${DISK_CRIT_PERCENT:-90}"
REPEAT_HOURS="${DISK_CRIT_REPEAT_HOURS:-6}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/zartic360}"
MAX_AGE_HOURS="${BACKUP_MAX_AGE_HOURS:-26}"
STATE_DIR="${STATE_DIR:-/var/lib/zartic360-ops}"
# Sem espaço, não dá para gravar o estado, mas o alerta sai assim mesmo.
mkdir -p "$STATE_DIR" || true
# Com o disco em 100%, o estado vai para a memória (/run); sem ele, o mesmo alerta sairia a cada rodada.
STATE_FALLBACK_DIR="${STATE_FALLBACK_DIR:-/run/zartic360-ops}"

HELPER_IMAGE="${BACKUP_HELPER_IMAGE:-node:22-slim}"
today="$(date -u +%Y-%m-%d)"
worst=0
declare -A seen=()

# report <chave> <ok|warning|critical> <mensagem>: alerta só na mudança de nível, e repete o crítico.
report() {
  local key="$1" level="$2" message="$3" code=0
  case "$level" in warning) code=1 ;; critical) code=2 ;; esac
  if [ "$code" -gt "$worst" ]; then worst=$code; fi
  local state fallback previous="" last="" now
  state="disk-$(printf '%s' "$key" | tr -c 'A-Za-z0-9_-' '_').state"
  fallback="$STATE_FALLBACK_DIR/$state"
  state="$STATE_DIR/$state"
  read -r previous last 2>/dev/null < <(cat "$fallback" 2>/dev/null || cat "$state" 2>/dev/null) || true
  previous="${previous:-ok}"; last="${last:-0}"
  now="$(date -u +%s)"
  if [ "$level" != "$previous" ]; then
    if [ "$level" = ok ]; then notify info "$message: voltou ao normal"; else notify "$level" "$message"; fi
  elif [ "$level" = critical ] && [ $((now - last)) -ge $((REPEAT_HOURS * 3600)) ]; then
    notify critical "$message (continua)"
  else
    return 0
  fi
  # Alerta recusado pelo canal: o nível não é gravado, e a próxima rodada tenta de novo. Falta de espaço para gravar
  # também não pode calar os outros alertas.
  [ "$NOTIFY_SENT" = 1 ] || return 0
  if { echo "$level $now" > "$state"; } 2>/dev/null; then
    rm -f "$fallback"
  else
    { mkdir -p "$STATE_FALLBACK_DIR" && echo "$level $now" > "$fallback"; } 2>/dev/null || true
  fi
}

# Compara o uso de um disco com os limites. key = sistema de arquivos.
check() {
  local key="$1" label="$2" size="$3" used="$4" pct="$5" level=ok
  [ -n "${seen[$key]:-}" ] && return 0
  seen[$key]=1
  if [ "$pct" -ge "$CRIT" ]; then level=critical; elif [ "$pct" -ge "$WARN" ]; then level=warning; fi
  report "$key" "$level" "disco $label em ${pct}% (aviso ${WARN}%, crítico ${CRIT}%; $((used / 1024 / 1024)) de $((size / 1024 / 1024)) GiB)"
}

# 1) Discos do host: raiz, backups e caminhos extras. Vem primeiro porque só depende do df: com o disco cheio, o Docker
#    pode não conseguir criar o contêiner da medição seguinte.
paths=("/" "$BACKUP_DIR")
for extra in ${DISK_ALERT_EXTRA_PATHS:-}; do paths+=("$extra"); done
for path in "${paths[@]}"; do
  [ -e "$path" ] || continue
  # df -P: tamanho e uso em blocos de 1 KiB, uma linha por sistema de arquivos.
  read -r _ size used _ pct mount < <(df -Pk "$path" | awk 'NR==2 {print $1, $2, $3, $4, $5, $6}')
  check "host$mount" "$mount" "$size" "$used" "${pct%\%}"
done

# 2) Volumes uploads-data e postgres-data, medidos de dentro de um container que os monta só leitura: vê o disco
#    onde o Docker guarda os volumes sem exigir root nem o caminho interno do Docker (vale também no Docker Desktop).
volumes=(); mounts=()
for v in uploads-data postgres-data; do
  name="${COMPOSE_PROJECT_NAME}_$v"
  if timeout -k 5 30 docker volume inspect "$name" >/dev/null 2>&1; then volumes+=("$v"); mounts+=(-v "$name:/vol/$v:ro"); fi
done
declare -A vol_kib=()
docker_fs=""
# timeout: um Docker travado não responde nem dá erro, e prenderia o script antes do alerta.
if ! timeout -k 5 30 docker version >/dev/null 2>&1; then
  report docker-measure critical "o Docker não responde: o sistema pode estar fora do ar"
elif [ "${#volumes[@]}" -gt 0 ]; then
  # Uma linha "df <fs> <total> <usado> <pct>" do disco dos volumes e uma "du <volume> <KiB>" por volume.
  if measures="$(timeout -k 5 300 docker run --rm --network none --user 0:0 "${mounts[@]}" "$HELPER_IMAGE" sh -c '
    df -Pk "/vol/$1" | awk "NR==2 {print \"df\", \$1, \$2, \$3, \$5}"
    for v in "$@"; do echo "du $v $(du -sk "/vol/$v" | cut -f1)"; done' sh "${volumes[@]}")"; then
    report docker-measure ok "medição dos volumes Docker"
  else
    measures=""
    report docker-measure critical "não foi possível medir os volumes Docker (docker run falhou): confira o disco e o Docker"
  fi
  while read -r kind a b c d; do
    case "$kind" in
      df) docker_fs="$b $c"; check "docker-volumes" "dos volumes Docker" "$b" "$c" "${d%\%}" ;;
      du) vol_kib[$a]="$b" ;;
    esac
  done <<< "$measures"
fi

# 3) Backup que deixou de rodar (cron parado, configuração quebrada) não gera falha nenhuma: só a idade denuncia. Sem
#    backup ainda, conta a partir da primeira execução deste script.
first_run="$STATE_DIR/first-run"
[ -f "$first_run" ] || touch "$first_run" || true
latest="$(find "$BACKUP_DIR" -mindepth 1 -maxdepth 1 -type d -name '20*Z' 2>/dev/null | sort | tail -1 || true)"
if [ -n "$(find "${latest:-$first_run}" -maxdepth 0 -mmin "+$((MAX_AGE_HOURS * 60))")" ]; then
  report backup-age critical "nenhum backup completo nas últimas ${MAX_AGE_HOURS} h (último: ${latest:-nenhum})"
else
  report backup-age ok "backup diário"
fi

# Crescimento: uma linha por dia com o uso do disco dos volumes, de cada volume e dos backups (KiB).
csv="$STATE_DIR/disk-usage.csv"
[ -f "$csv" ] || echo "data,disco_docker_total_kib,disco_docker_usado_kib,uploads_kib,postgres_kib,backups_kib" > "$csv" || true
if ! grep -q "^$today," "$csv"; then
  read -r dsize dused <<< "${docker_fs:- }"
  backups_kib=""
  [ -d "$BACKUP_DIR" ] && backups_kib="$(du -sk "$BACKUP_DIR" 2>/dev/null | cut -f1 || true)"
  echo "$today,${dsize:-},${dused:-},${vol_kib[uploads-data]:-},${vol_kib[postgres-data]:-},$backups_kib" >> "$csv" || true
fi

exit "$worst"
