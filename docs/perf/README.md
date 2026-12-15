# Desempenho (RNF-07)

Meta do RNF-07: **p95 < 300 ms nas leituras paginadas** e **< 800 ms nas escritas simples**, sem contar chamadas ao Auvo.

| Data | Ambiente | Resultado | Relatório |
|---|---|---|---|
| 2026-12-11 | Ensaio local (Docker Desktop, máquina de desenvolvimento), dados fictícios | Leituras e login dentro da meta; **relatório sem cache de cliente com 5 anos de histórico: p95 4,4 s** | [2026-12-11-ensaio-local.md](2026-12-11-ensaio-local.md) |
| 2026-12-15 | API local (`tsx`) e PostgreSQL descartável, mesma massa fictícia | Relatório sem cache do cliente antigo: p50 de 2,1 s para **0,33 s**, p95 de 2,2 s para 0,48 s, com o mesmo resultado (decisão D2) | [2026-12-15-relatorio-historico.md](2026-12-15-relatorio-historico.md) |

## Como rodar

Sempre num ambiente de ensaio, nunca na produção: a massa é fictícia e a API sobe com o rate limit aberto.

1. Suba a pilha de produção num projeto separado (`COMPOSE_PROJECT_NAME=zartic360-perf`, ver `DEVELOPER.md` §7.4), crie o proprietário e aceite o convite.
2. Hash da senha de carga e massa fictícia ([k6/seed.sql](k6/seed.sql)):
   ```bash
   PW="carga-$(openssl rand -hex 12)"
   HASH="$(deploy/compose.sh exec -T api node -e "import('/app/apps/api/dist/infra/crypto/password.js').then(async m => console.log(await m.createArgon2Hasher().hash(process.argv[1])))" "$PW")"
   ORG="$(deploy/compose.sh exec -T postgres sh -c 'psql -XtA -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "select id from organizations limit 1"')"
   deploy/compose.sh exec -T postgres sh -c 'psql -X -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v org="$1" -v hash="$2" -f -' sh "$ORG" "$HASH" < docs/perf/k6/seed.sql
   ```
3. Suba a API com `TRUST_PROXY=<sub-rede da edge>` (o login de carga varia o `X-Forwarded-For` para não bater no limite de 10/min por IP) e `RATE_LIMIT_MAX_PER_MINUTE` alto, por um override do Compose.
4. Rode o k6 pela imagem, na rede `edge`, direto na API ([k6/load.js](k6/load.js)):
   ```bash
   docker run --rm --network zartic360-perf_edge -v "$PWD/docs/perf/k6:/scripts:ro" \
     -e BASE=http://api:3333 -e ORIGIN=https://<SITE_ADDRESS> -e PASSWORD="$PW" \
     -e OLD_CUSTOMER_ID="<id do 'Cliente Fictício Antigo'>" grafana/k6 run /scripts/load.js
   ```
5. Registre o resultado num arquivo novo nesta pasta e uma linha na tabela acima. Derrube o projeto com `down -v`.

Cenários do `load.js`: leituras paginadas a 30/s e login a 2/s (carga esperada, valem para a meta); relatório do cliente antigo por uma pessoa, sem e com cache; saturação de leituras (20 usuários sem pausa) e de login (8 sem pausa), só informativas.
