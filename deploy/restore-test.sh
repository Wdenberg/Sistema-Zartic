#!/usr/bin/env bash
# Teste de restauração mensal (RNF-09, ADR-015): restaura o dump E o volume de uploads juntos, num ambiente separado,
# sobe a API e confere que há dados e que todo object_key de process_files, article_files e project_photos (e a miniatura) existe no
# volume restaurado, com o tamanho registrado no banco.
#
#   deploy/restore-test.sh <pasta do backup>      ex.: deploy/restore-test.sh /var/backups/zartic360/20261211T031500Z
#
# Ambiente separado: containers, volumes e rede próprios (prefixo zartic360-rt-<carimbo>), sem porta publicada e sem
# acesso à rede da produção. De preferência rode em outra máquina com Docker e a imagem da API; no próprio servidor
# também é seguro (nada da produção é tocado). Tudo é removido no fim.
# A API sobe com segredos descartáveis: as credenciais do Auvo restauradas não abrem (esperado), e nenhum convite vale.
#
# Saída: 0 = restaurado, API pronta e dados no banco e nenhum arquivo faltando; 1 = falhou. O resumo vai para o stdout: registre-o na
# tabela "Testes de restauração" do DEVELOPER.md §7.7.
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib/common.sh"

src="${1:?uso: deploy/restore-test.sh <pasta do backup>}"
# Imagem da API: RESTORE_API_IMAGE, ou a versão do .env da raiz (API_VERSION), como a produção.
API_IMAGE="${RESTORE_API_IMAGE:-}"
if [ -z "$API_IMAGE" ]; then
  API_IMAGE="$(api_image)" || { echo "defina RESTORE_API_IMAGE (ex.: zartic360-api:1.4.0) ou API_VERSION no .env" >&2; exit 1; }
fi
HELPER_IMAGE="${BACKUP_HELPER_IMAGE:-node:22-slim}"
PG_IMAGE="${RESTORE_PG_IMAGE:-postgres:16-alpine}"
REDIS_IMAGE="${RESTORE_REDIS_IMAGE:-redis:7-alpine}"

if [ ! -f "$src/db.dump" ] || [ ! -f "$src/uploads.tar.gz" ] || [ ! -f "$src/SHA256SUMS" ]; then
  echo "faltam db.dump, uploads.tar.gz ou SHA256SUMS em $src" >&2
  exit 1
fi
( cd "$src" && sha256sum --check --quiet SHA256SUMS ) || { echo "SHA256SUMS não confere: backup corrompido" >&2; exit 1; }
case "$src" in /* | [A-Za-z]:/*) ;; *) echo "use o caminho absoluto da pasta do backup" >&2; exit 1 ;; esac
src="${src%/}"

id="zartic360-rt-$(date -u +%Y%m%dT%H%M%SZ)"
net="$id"
pg_password="$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')"

keys_file="$(mktemp)"
cleanup() {
  rm -f "$keys_file"
  docker rm -f -v "$id-api" "$id-pg" "$id-redis" >/dev/null 2>&1 || true
  docker volume rm "$id-pg" "$id-uploads" >/dev/null 2>&1 || true
  docker network rm "$net" >/dev/null 2>&1 || true
}
trap cleanup EXIT

started="$(date -u +%s)"
log "restauração $id a partir de $src"
docker network create --internal "$net" >/dev/null
docker volume create "$id-pg" >/dev/null
docker volume create "$id-uploads" >/dev/null

docker run -d --name "$id-pg" --network "$net" -v "$id-pg:/var/lib/postgresql/data" \
  -e POSTGRES_USER=zartic -e POSTGRES_DB=zartic360 -e POSTGRES_PASSWORD="$pg_password" "$PG_IMAGE" >/dev/null
docker run -d --name "$id-redis" --network "$net" "$REDIS_IMAGE" >/dev/null
for _ in $(seq 1 60); do docker exec "$id-pg" pg_isready -U zartic -d zartic360 >/dev/null 2>&1 && break; sleep 1; done
docker exec "$id-pg" pg_isready -U zartic -d zartic360 >/dev/null

log "pg_restore"
docker exec -i "$id-pg" pg_restore --username zartic --dbname zartic360 --no-owner --no-privileges --exit-on-error < "$src/db.dump"

log "volume de uploads"
# Mesmo ponto de montagem do backup: o tar tem a pasta "uploads" (a raiz do volume, com dono e modo).
docker run --rm --network none --user 0:0 -v "$id-uploads:/data/uploads" -v "$src:/backup:ro" \
  "$HELPER_IMAGE" tar --numeric-owner -xpzf /backup/uploads.tar.gz -C /data

log "API $API_IMAGE"
docker run -d --name "$id-api" --network "$net" --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges:true \
  -v "$id-uploads:/data/uploads" \
  -e NODE_ENV=production -e LOG_LEVEL=warn \
  -e PUBLIC_APP_URL=https://restauracao.zartic360.invalid \
  -e DATABASE_URL="postgres://zartic:$pg_password@$id-pg:5432/zartic360" \
  -e REDIS_URL="redis://$id-redis:6379" \
  -e JWT_SECRET="$(head -c 48 /dev/urandom | base64 | tr -d '\n')" \
  -e INTEGRATION_VAULT_KEY="$(head -c 32 /dev/urandom | base64 | tr -d '\n')" \
  -e STORAGE_LOCAL_ROOT=/data/uploads \
  "$API_IMAGE" >/dev/null

ready=""
for _ in $(seq 1 60); do
  ready="$(docker exec "$id-api" node -e "fetch('http://127.0.0.1:3333/health/ready').then(async r=>{console.log(r.status, await r.text())}).catch(e=>console.log('erro', e.message))" 2>/dev/null || true)"
  case "$ready" in 200*) break ;; esac
  sleep 1
done

psql() { docker exec -i "$id-pg" psql --username zartic --dbname zartic360 -tA -v ON_ERROR_STOP=1 "$@"; }
counts="$(psql -c "select 'organizations=' || (select count(*) from organizations) || ' users=' || (select count(*) from users) || ' customers=' || (select count(*) from customers) || ' operations=' || (select count(*) from operations) || ' process_files=' || (select count(*) from process_files) || ' audit_log=' || (select count(*) from audit_log)")"
# article_files não existe num backup anterior à migration 0010; project_photos, à 0015.
: > "$keys_file"
# A miniatura não tem o tamanho no banco (0 = não comparar).
for source in process_files:object_key:size_bytes article_files:object_key:size_bytes project_photos:object_key:size_bytes project_photos:thumb_key:0; do
  IFS=: read -r table column size <<< "$source"
  if [ "$(psql -c "select to_regclass('public.$table') is not null")" = "t" ]; then
    psql -c "select $size || ' ' || $column from $table order by $column" >> "$keys_file"
  fi
done
total="$(grep -c . "$keys_file" || true)"
missing="$(docker run --rm -i --network none --user 0:0 -v "$id-uploads:/data/uploads:ro" "$HELPER_IMAGE" \
  sh -c 'n=0; while read -r size k; do
      [ -z "$k" ] && continue
      f="/data/uploads/$k"
      if [ ! -s "$f" ]; then echo "faltando ou vazio: $k" >&2; n=$((n+1))
      elif [ "$size" != 0 ] && [ "$(stat -c %s "$f")" != "$size" ]; then echo "tamanho diferente: $k" >&2; n=$((n+1)); fi
    done; echo $n' < "$keys_file")"
perms="$(docker run --rm --network none --user 0:0 -v "$id-uploads:/data/uploads:ro" "$HELPER_IMAGE" \
  sh -c 'stat -c "%u:%g %a" /data/uploads; f=$(find /data/uploads -type f | head -1); [ -n "$f" ] && stat -c "%u:%g %a" "$f" || echo "sem arquivos"')"

elapsed=$(( $(date -u +%s) - started ))
ok=1
case "$ready" in 200*) ;; *) ok=0 ;; esac
[ "$missing" = "0" ] || ok=0
# Um dump vazio, ou do banco errado, restaura sem erro: sem organização e usuário não é o backup da produção.
case "$counts" in *organizations=0* | *users=0*) ok=0 ;; esac

cat <<RESUMO

Teste de restauração — $(date -u +%Y-%m-%d)
  backup:        $(basename "$src")
  imagem da API: $API_IMAGE
  /health/ready: ${ready:-sem resposta}
  contagens:     $counts
  anexos:        $total arquivos de process_files, article_files e project_photos, $missing faltando ou com tamanho diferente
  permissões:    $(echo "$perms" | tr '\n' ' ')(raiz e um arquivo; esperado 1000:1000 700 e 1000:1000 600)
  duração:       ${elapsed}s
  resultado:     $([ "$ok" = 1 ] && echo "OK" || echo "FALHOU")
RESUMO

if [ "$ok" != 1 ]; then
  notify critical "teste de restauração do backup $(basename "$src") FALHOU (ready: ${ready:-sem resposta}; $counts; arquivos com problema: $missing)"
  exit 1
fi
