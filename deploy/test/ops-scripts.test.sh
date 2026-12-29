#!/usr/bin/env bash
# Testes do backup, do alerta de disco e da leitura do ops.env, com um `docker` e um `curl` de mentira: não tocam em
# contêiner, volume nem rede. O restore.sh e o deploy.sh dependem do Docker de verdade e são ensaiados à mão (DEVELOPER.md §7.4).
#
#   deploy/test/ops-scripts.test.sh
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

mkdir -p "$tmp/bin" "$tmp/app"
cp -R "$root/deploy" "$tmp/app/deploy"
rm -f "$tmp/app/deploy/ops.env"
cat > "$tmp/bin/docker" <<'FAKE'
#!/usr/bin/env bash
case "$*" in
  *pg_dump*) if [ -n "${FAKE_SLOW:-}" ]; then sleep 2; fi; echo dump; exit "${FAKE_DUMP:-0}" ;;
  "version"*) if [ -n "${FAKE_HANG:-}" ]; then exec sleep 60; fi; exit "${FAKE_DAEMON:-0}" ;;
  "volume inspect"*) exit 0 ;;
  *"tar --numeric-owner"*)
    for arg in "$@"; do case "$arg" in *:/backup) echo fotos > "${arg%:/backup}/uploads.tar.gz" ;; esac; done
    exit "${FAKE_TAR:-0}" ;;
  "run "*) [ "${FAKE_RUN:-0}" = 0 ] || exit "$FAKE_RUN"; echo "df x 1000 100 10%"; echo "du uploads-data 1"; echo "du postgres-data 1" ;;
esac
FAKE
# shellcheck disable=SC2016
printf '#!/bin/sh\necho "$*" >> "%s/webhook.log"\nexit "${FAKE_CURL:-0}"\n' "$tmp" > "$tmp/bin/curl"
printf '#!/bin/sh\nexit 0\n' > "$tmp/bin/logger"
# ssh de mentira: ignora as opções e o host, e roda o comando aqui.
cat > "$tmp/bin/ssh" <<'FAKE'
#!/usr/bin/env bash
while [ "${1#-}" != "$1" ]; do if [ "$1" = -o ] || [ "$1" = -l ]; then shift; fi; shift; done
shift
exec sh -c "$*"
FAKE
chmod +x "$tmp"/bin/*
printf '#!/bin/sh\nshift 3; exec "%s" 1 "$@"\n' "$(command -v timeout)" > "$tmp/bin/timeout"
chmod +x "$tmp/bin/timeout"
export STATE_FALLBACK_DIR="$tmp/run" PATH="$tmp/bin:$PATH" ALERT_WEBHOOK_URL=http://alerta.invalid ALERT_EMAIL="" DISK_WARN_PERCENT=101 DISK_CRIT_PERCENT=102 BACKUP_FREE_MARGIN_MB=1 RETENTION_DAYS=14

failures=0
ok() { if "${@:2}"; then echo "ok    $1"; else echo "FALHA $1"; failures=$((failures + 1)); fi; }
# run <saída esperada> <comando...>
run() { local want="$1" got=0; shift; "$@" >"$tmp/out" 2>&1 || got=$?; [ "$got" = "$want" ] || { sed 's/^/      /' "$tmp/out"; echo "      saída $got, esperada $want"; return 1; }; }
alerts() { if [ -f "$tmp/webhook.log" ]; then grep -c "$1" "$tmp/webhook.log" || true; else echo 0; fi; }
count() { find "$1" -mindepth 1 -maxdepth 1 -name "${2:-20*Z}" | wc -l; }
fresh() { chmod -R u+w "$tmp/state" 2>/dev/null || true; rm -rf "${tmp:?}/run" "$tmp/backups" "$tmp/out-of-server" "$tmp/state" "$tmp/webhook.log"; mkdir -p "$tmp/backups" "$tmp/out-of-server"; export BACKUP_DIR="$tmp/backups" STATE_DIR="$tmp/state"; unset BACKUP_REMOTE; }
old() { mkdir -p "$1/$2"; echo x > "$1/$2/db.dump"; touch -d "$3 days ago" "$1/$2"; }
backup="$tmp/app/deploy/backup.sh"
alert="$tmp/app/deploy/disk-alert.sh"

fresh
ok "backup local: sai com 2, avisa e fica completo" run 2 "$backup"
ok "  uma pasta, sem parcial" test "$(count "$BACKUP_DIR")/$(count "$BACKUP_DIR" '.parcial-*')" = 1/0

fresh
ok "envio durante a cópia (tar 1): o backup vale" run 2 env FAKE_TAR=1 "$backup"
ok "erro do tar (2): falha" run 1 env FAKE_TAR=2 "$backup"
ok "  alerta crítico, sem parcial" test "$(alerts critical)/$(count "$BACKUP_DIR" '.parcial-*')" = 1/0

fresh
for i in 1 2 3 4 5; do old "$BACKUP_DIR" "2020010${i}T000000Z" $((60 - i)); done
ok "falha do pg_dump também limpa os vencidos" run 1 env FAKE_DUMP=1 "$backup"
ok "  com alerta, sem parcial" test "$(alerts critical)/$(count "$BACKUP_DIR" '.parcial-*')" = 1/0
ok "  e guarda os 3 mais recentes" test "$(count "$BACKUP_DIR")$([ -d "$BACKUP_DIR/20200105T000000Z" ] && echo s)" = 3s

fresh
old "$BACKUP_DIR" 20200101T000000Z 60
ok "sem espaço: falha antes de copiar" run 1 env BACKUP_FREE_MARGIN_MB=999999999 "$backup"
ok "  dizendo o motivo, com o backup antigo no lugar" grep -q "espaço insuficiente" "$tmp/out"
ok "  o único backup fica" test "$(count "$BACKUP_DIR")" = 1
ok "restauração: só a cópia local, sem limpar nada" run 0 env BACKUP_LOCAL_ONLY=1 BACKUP_MIN_KEEP=0 "$backup"
ok "  os dois ficam" test "$(count "$BACKUP_DIR")" = 2

for remote in "$tmp/out-of-server" "backup@nas.invalid:$tmp/out-of-server/"; do
  fresh
  export BACKUP_REMOTE="$remote"
  old "$tmp/out-of-server" 20200101T000000Z 60
  mkdir "$tmp/out-of-server/outra-coisa"
  ok "destino sem o marcador (${remote%%/*}): recusa" run 1 "$backup"
  touch "$tmp/out-of-server/.zartic360-backups"
  sleep 1
  ok "destino pronto: copia" run 0 "$backup"
  ok "  sem apagar o histórico nem o que não é dele" test "$(count "$tmp/out-of-server")$(count "$tmp/out-of-server" outra-coisa)" = 21
  newest="$(find "$tmp/out-of-server" -maxdepth 1 -name '20*Z' | sort | tail -1)"
  ok "  cópia íntegra" run 0 sh -c "cd '$newest' && sha256sum -c SHA256SUMS"
done

fresh
export BACKUP_REMOTE="$tmp/out-of-server"
touch "$tmp/out-of-server/.zartic360-backups"
for i in 1 2 3 4 5; do old "$tmp/out-of-server" "2020010${i}T000000Z" $((60 - i)); done
printf '#!/bin/sh\nexit 11\n' > "$tmp/bin/rsync"; chmod +x "$tmp/bin/rsync"
ok "destino cheio: a cópia falha" run 1 "$backup"
rm "$tmp/bin/rsync"
ok "  mas os vencidos de lá saem, e os 3 mais recentes ficam" test "$(count "$tmp/out-of-server")" = 3

fresh
FAKE_SLOW=1 "$backup" >/dev/null 2>&1 & pid=$!
sleep 1; kill -TERM "$pid"; got=0; wait "$pid" || got=$?
ok "backup interrompido: falha com alerta, sem parcial" test "$got/$(alerts critical)/$(count "$BACKUP_DIR" '.parcial-*')" = 1/1/0

fresh
ok "alerta: tudo certo" run 0 "$alert"
ok "  em silêncio" test "$(alerts zartic360)" = 0
ok "docker run falha: crítico" run 2 env FAKE_RUN=125 "$alert"
ok "  avisado" test "$(alerts 'não foi possível medir')" = 1
ok "Docker parado: crítico" run 2 env FAKE_DAEMON=1 "$alert"

fresh
old "$BACKUP_DIR" 20200101T000000Z 2
ok "Docker travado: crítico, sem prender o script" run 2 env FAKE_HANG=1 "$alert"
ok "  e o backup atrasado também é avisado" test "$(alerts 'o Docker não responde')/$(alerts 'nenhum backup completo')" = 1/1

fresh
printf '#!/bin/sh\nexit 1\n' > "$tmp/bin/mail"; chmod +x "$tmp/bin/mail"
for _ in 1 2; do ok "um canal quebrado e outro bom: crítico" run 2 env ALERT_EMAIL=ti@empresa.invalid FAKE_DAEMON=1 "$alert"; done
ok "  o canal bom não recebe repetido" test "$(alerts 'o Docker não responde')" = 1

fresh
mkdir -p "$STATE_DIR"; touch "$STATE_DIR/first-run"; chmod 500 "$STATE_DIR"
for _ in 1 2; do ok "sem poder gravar o estado: crítico" run 2 env FAKE_DAEMON=1 "$alert"; done
ok "  o estado vai para a memória, sem repetir" test "$(alerts 'o Docker não responde')" = 1

fresh
ok "disco cheio com o webhook fora: crítico" run 2 env FAKE_CURL=1 DISK_WARN_PERCENT=0 DISK_CRIT_PERCENT=0 "$alert"
rm -f "$tmp/webhook.log"
ok "  a rodada seguinte tenta de novo" run 2 env DISK_WARN_PERCENT=0 DISK_CRIT_PERCENT=0 "$alert"
sent="$(alerts critical)"
ok "  e avisa" test "$sent" -gt 0
ok "  depois de aceito, não repete" run 2 env DISK_WARN_PERCENT=0 DISK_CRIT_PERCENT=0 "$alert"
ok "  mesma contagem" test "$(alerts critical)" = "$sent"

fresh
old "$BACKUP_DIR" 20200101T000000Z 2
ok "último backup com 2 dias: crítico" run 2 "$alert"
ok "  avisado" test "$(alerts 'nenhum backup completo')" = 1

# A última linha não tem quebra; a do meio tem um nome inválido.
printf 'BACKUP_MIN_KEEP=7\nNOME-RUIM=1\nALERT_ULTIMA=lida' > "$tmp/app/deploy/ops.env"
# shellcheck disable=SC2016
ok "ops.env: ignora o nome inválido e lê a última linha sem quebra" run 0 bash -euc '. "$1/deploy/lib/common.sh"; [ "$BACKUP_MIN_KEEP/$ALERT_ULTIMA" = 7/lida ]' _ "$tmp/app"

[ "$failures" = 0 ] || { echo "$failures falha(s)"; exit 1; }
echo "tudo certo"
