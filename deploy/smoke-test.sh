#!/usr/bin/env bash
# Smoke test da implantação (B11, DEVELOPER.md §7.4): TLS, HSTS, roteamento, front (rotas do app, cache, 404),
# questionários só com sessão, /docs e /metrics só da rede interna e, principalmente, que NENHUM arquivo de
# /data/uploads é servido pelo proxy.
#
#   deploy/smoke-test.sh [URL]        padrão: https://$SITE_ADDRESS (do .env da raiz)
#
# SMOKE_HTTP_PORT: porta HTTP publicada, se não for a 80. CURL_OPTS acrescenta opções ao curl (ex.: "--cacert /caminho/root.crt" com TLS_MODE=internal, ou
# "--resolve zartic360.empresa.local:443:127.0.0.1" no próprio servidor). Rodado no servidor, pega uma chave real de
# process_files para o teste do anexo. Sai com 1 na primeira verificação que falhar.
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib/common.sh"

site="$(compose --profile app config --format json 2>/dev/null | sed -n 's/.*"SITE_ADDRESS": *"\([^"]*\)".*/\1/p' | head -1)"
base="${1:-https://${site:-localhost}}"
base="${base%/}"
read -r -a extra <<< "${CURL_OPTS:-}"
failures=0

req() { curl -sS -o "$tmp_body" -D "$tmp_headers" -w '%{http_code}' "${extra[@]}" "$@"; }
tmp_body="$(mktemp)"; tmp_headers="$(mktemp)"; tmp_index="$(mktemp)"
trap 'rm -f "$tmp_body" "$tmp_headers" "$tmp_index"' EXIT

check() {
  local label="$1" expected="$2" got="$3"
  if [[ "$got" =~ ^($expected)$ ]]; then printf '  ok    %s (%s)\n' "$label" "$got"; else printf '  FALHA %s: esperado %s, veio %s\n' "$label" "$expected" "$got"; failures=$((failures + 1)); fi
}
header() { { grep -i "^$1:" "$tmp_headers" || true; } | head -1 | cut -d: -f2- | tr -d '\r' | sed 's/^ *//'; }

echo "smoke test em $base"

host="${base#https://}"; host="${host%%/*}"; host="${host%%:*}"
# SMOKE_HTTP_PORT: porta HTTP publicada (HTTP_PORT do .env), se não for a 80.
code="$(curl -sS -o /dev/null -w '%{http_code} %{redirect_url}' "${extra[@]}" "http://$host${SMOKE_HTTP_PORT:+:$SMOKE_HTTP_PORT}/qualquer" || true)"
check "HTTP redireciona para HTTPS" "30[178] https://.*" "$code"

check "GET /health/ready" "200" "$(req "$base/health/ready")"
grep -q '"status":"ok"' "$tmp_body" || { echo "  FALHA /health/ready sem status ok: $(cat "$tmp_body")"; failures=$((failures + 1)); }
check "HSTS" "max-age=[0-9]{7,}.*" "$(header strict-transport-security)"
check "Server oculto" "" "$(header server)"

check "GET /api/auth/me sem sessão" "401" "$(req "$base/api/auth/me")"
check "  Cache-Control no-store" "private, no-store" "$(header cache-control)"
check "  envelope de erro" "UNAUTHENTICATED" "$(sed -n 's/.*"code":"\([A-Z_]*\)".*/\1/p' "$tmp_body")"

# Front (ADR-013 §2.2 e §2.6): o index.html só nas rotas do app; o resto é arquivo ou 404.
check "GET / (front)" "200" "$(req "$base/")"
check "  Cache-Control no-cache" "no-cache" "$(header cache-control)"
cp "$tmp_body" "$tmp_index"
grep -q 'id="root"' "$tmp_index" || { echo "  FALHA / não é o index.html do app"; failures=$((failures + 1)); }
for path in /login /convite /customers /admin/usuarios; do
  check "GET $path → index.html do app" "200" "$(req "$base$path")"
  cmp -s "$tmp_body" "$tmp_index" || { echo "  FALHA $path não devolveu o index.html do app"; failures=$((failures + 1)); }
done
asset="$(grep -o '/assets/[^"]*\.js' "$tmp_index" | head -1 || true)"
if [ -n "$asset" ]; then
  check "GET $asset" "200" "$(req "$base$asset")"
  check "  Cache-Control immutable" "public, max-age=31536000, immutable" "$(header cache-control)"
else
  echo "  FALHA index.html sem script em /assets/"; failures=$((failures + 1))
fi
for path in /caminho-inexistente /customersx /.vite/manifest.json; do
  check "GET $path → 404" "404" "$(req "$base$path")"
done

# Questionários só com sessão (ADR-013 §2.13): sem cookie, o proxy manda para o login e volta para a página depois.
check "GET /questionarios/index.html sem sessão" "302" "$(req "$base/questionarios/index.html?vaga=manutencao")"
check "  redireciona ao login com next" "/login\?next=%2Fquestionarios%2Findex\.html%3Fvaga%3Dmanutencao" "$(header location)"

# Nunca servir /data/uploads: caminhos "óbvios" e uma chave real, fora de /api → 404 do front, nunca o arquivo.
# shellcheck disable=SC2016 # as variáveis são do contêiner: quem as expande é o sh de lá
key="$(compose exec -T postgres sh -c 'psql -X -tA --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -c "select object_key from process_files limit 1"' 2>/dev/null | tr -d '\r' || true)"
key="${key:-processes/00000000-0000-4000-8000-000000000000/00000000-0000-4000-8000-000000000000/00000000-0000-4000-8000-000000000000}"
for path in "/uploads/$key" "/data/uploads/$key" "/$key" "/data/uploads/" "/uploads/"; do
  code="$(req "$base$path")"
  ctype="$(header content-type)"
  case "$path" in
    # A chave começa por processes/, que é rota do app: o proxy devolve o index.html, nunca o arquivo.
    /processes/*)
      check "GET $path → index.html do app" "200" "$code"
      cmp -s "$tmp_body" "$tmp_index" || { echo "  FALHA $path não devolveu o index.html do app"; failures=$((failures + 1)); }
      ;;
    *) check "GET $path → 404 do front" "404" "$code" ;;
  esac
  case "$ctype" in application/pdf* | image/* | application/octet-stream*) echo "  FALHA $path respondeu um arquivo ($ctype)"; failures=$((failures + 1)) ;; esac
done

# /docs e /metrics: da rede interna, a API responde; de fora, 404. Este teste roda de dentro: confira de fora à mão
# (DEVELOPER.md §7.4, passo "de fora da rede interna").
check "GET /docs (rede interna)" "200|301|302" "$(req "$base/docs")"
check "GET /metrics (rede interna)" "200|401" "$(req "$base/metrics")"

if [ "$failures" -gt 0 ]; then
  echo "smoke test: $failures falha(s)"
  exit 1
fi
echo "smoke test: tudo ok"
