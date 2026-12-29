# DEVELOPER.md — Guia do desenvolvedor · Zartic 360°

Como preparar a máquina, rodar o projeto, configurar o ambiente e entregar mudanças. Regras de código: [`AGENTS.md`](AGENTS.md). O que construir: [`SPEC.md`](SPEC.md) e [`docs/spec/`](docs/spec/). Por que foi construído assim: [`docs/ADR/`](docs/ADR/).

---

## 1. Pré-requisitos

| Ferramenta | Versão | Verificar |
|---|---|---|
| Node.js | **22.13+** (LTS 22) | `node -v` |
| pnpm | **12.x** (versão fixada em `packageManager` na raiz) | `npm install -g pnpm@12.25.1 && pnpm -v` (Node 25+ não traz mais o Corepack) |
| Docker Engine + Compose v2 | Docker 24+, Compose 2.20+ | `docker compose version` |
| Git | 2.40+ | `git --version` |
| OpenSSL | qualquer | `openssl version` (para gerar segredos) |

Opcionais: cliente `psql`, extensão ESLint e Vitest no editor.

Portas usadas localmente: **3333** (API), **5432** (PostgreSQL), **6379** (Redis), **3000** (front), **3100** (front do E2E, §6.3) e, só com o S3 opcional (profile `s3`), **8333** (SeaweedFS). As portas do Compose são configuráveis no `.env` da raiz (`POSTGRES_PORT`, `REDIS_PORT`, `S3_PORT`, `API_PORT`), caso outro projeto já as use.

---

## 2. Estrutura do repositório

```
zartic360/
├─ AGENTS.md · SPEC.md · DEVELOPER.md
├─ docs/spec/                # especificação de cada módulo (índice no SPEC.md)
├─ docs/changelog/unreleased/  # fragmentos do changelog da spec, um por branch (§7.4)
├─ docs/ADR/                 # decisões arquiteturais
├─ docker-compose.yml        # postgres, redis (+ api no profile "app"; seaweedfs no profile "s3")
├─ docker-compose.override.yml  # só dev: publica as portas em 127.0.0.1
├─ .env.example              # variáveis do Compose (copie para .env na raiz)
├─ pnpm-workspace.yaml
└─ apps/
   ├─ web/                   # front: SPA Vite + React + TypeScript (ADR-013)
   │  ├─ src/                # código novo (React)
   │  ├─ public/             # copiado sem build: legacy/ (scripts clássicos), questionarios/, favicon
   │  ├─ tests/              # conferência das rotas do Caddyfile e da ausência dos globais do legado
   │  └─ Dockerfile          # build do dist no deploy (sem Node no servidor)
   └─ api/                   # backend Node.js + TypeScript
      ├─ src/                # código (ver AGENTS.md §3)
      ├─ migrations/         # SQL versionado (drizzle-kit) — nunca editar à mão após merge
      ├─ test/               # integração (PGlite), contrato do storage e fakes
      ├─ uploads/            # arquivos em dev (STORAGE_LOCAL_ROOT=./uploads; no .gitignore)
      ├─ .env.example
      └─ Dockerfile
```

---

## 3. Setup local, passo a passo

```bash
# 1. Clonar e instalar
git clone <url-do-repositorio> zartic360 && cd zartic360
npm install -g pnpm@12.25.1   # ou corepack enable, no Node 22
pnpm install                  # API e front (para só a API: --filter "@zartic360/api...")

# 2. Criar os .env a partir dos exemplos (raiz = Compose; apps/api = API)
cp .env.example .env
cp apps/api/.env.example apps/api/.env

# 3. Gerar os segredos e colar no apps/api/.env
openssl rand -base64 48   # → JWT_SECRET
openssl rand -base64 32   # → INTEGRATION_VAULT_KEY (precisa ter exatamente 32 bytes)

# 4. Subir a infraestrutura (PostgreSQL e Redis). Os arquivos ficam no disco, em apps/api/uploads (ADR-015).
docker compose up -d postgres redis
docker compose ps          # serviços "healthy"

# 5. Aplicar as migrations
pnpm --filter @zartic360/api db:migrate:dev

# 6. Criar a organização e o proprietário (imprime o link de convite para definir a senha)
pnpm --filter @zartic360/api owner:create -- --org "Zartic" --name "Seu Nome" --email voce@empresa.com.br

# 7. Rodar a API em modo watch
pnpm --filter @zartic360/api dev
```

Verificação:
- `http://localhost:3333/health/ready` → `{"status":"ok", ...}` (`storage: ok` = `apps/api/uploads` criada e gravável)
- `http://localhost:3333/docs` → Swagger UI
- Com o front rodando (`pnpm --filter web dev`, abaixo), abra o link de convite impresso no passo 6 (`http://localhost:3000/convite#token=…`): a tela tira o token da barra, você define a senha e entra no sistema. Depois, o login é em `http://localhost:3000/login`.

**Docker Compose:**
- O `docker-compose.yml` é a base segura para produção (PostgreSQL, Redis e SeaweedFS sem porta publicada).
- O `docker-compose.override.yml`, carregado automaticamente em desenvolvimento, publica as portas só em `127.0.0.1`.
- Usuário, senha e portas vêm do `.env` da **raiz** (modelo em `.env.example`: `POSTGRES_*`, `*_PORT`), com padrões de desenvolvimento. As variáveis `S3_*` desse arquivo só importam com o profile `s3`, e aí precisam ser as mesmas do `apps/api/.env`.
- **Porta ocupada** por outro projeto: mude `POSTGRES_PORT`, `REDIS_PORT` ou `S3_PORT` no `.env` da raiz e ajuste `DATABASE_URL`, `REDIS_URL` ou `S3_ENDPOINT` no `apps/api/.env` para a mesma porta.

**Arquivos (disco local, ADR-015):**
- Com `STORAGE_DRIVER=local` (padrão), a API grava em `STORAGE_LOCAL_ROOT`. Em dev é `./uploads`, ou seja, `apps/api/uploads`: criada no boot e ignorada pelo Git.
- A chave do arquivo é o caminho relativo à raiz (`processes/<org>/<run>/<fileId>`, `articles/<org>/<artigo>/<fileId>` ou `projects/<org>/<projeto>/<fotoId>`, com a miniatura em `<fotoId>.thumb.webp`), com pastas `0700` e arquivos `0600`. O tipo do arquivo não fica no disco: está em `process_files.mime`, `article_files.mime` ou `project_photos.mime`.
- API no Docker: os arquivos vão para o volume `uploads-data`, montado em `/data/uploads` e com dono `node`. Para listar: `docker compose exec api ls -lR /data/uploads`.
- Essa pasta nunca é servida por HTTP. O download é sempre pela API, com checagem de escopo.

**S3 opcional (SeaweedFS, profile `s3`, ADR-014/015)**, para exercitar o driver S3 ou ensaiar o `storage:migrate`:
- `docker compose --profile s3 up -d seaweedfs seaweedfs-init`. O `seaweedfs-init` cria o bucket com versionamento e encerra; pode ser rodado de novo sem efeito colateral.
- Para a API usar o S3: no `apps/api/.env`, `STORAGE_DRIVER=s3` e as `S3_*` (estão comentadas no modelo), com as mesmas credenciais e o mesmo bucket do `.env` da raiz. Volte para `local` ao terminar.
- Só o gateway S3 (`http://localhost:8333`) é publicado. Acesso anônimo é negado.
- Inspecionar o bucket: `aws --endpoint-url http://localhost:8333 s3 ls s3://zartic360-files --recursive`, com as mesmas credenciais.

**pnpm 12:** dependências com script de instalação precisam estar em `allowBuilds` no `pnpm-workspace.yaml` (hoje `argon2` e `esbuild`). O pnpm também recusa versões publicadas há menos de 1 dia (`minimumReleaseAge`); prefira uma versão anterior a adicionar exceções.

**Dependabot** (`.github/dependabot.yml`): toda segunda-feira, abre PRs contra a `Developer` com as versões novas das dependências **de produção** da API e do front. Minor e patch vêm juntos; cada major, separada. As de desenvolvimento ficam por conta da equipe.
- O PR segue o fluxo do §7.3: CI verde e aprovação humana. Nada entra sozinho.
- **Correção de segurança** não espera a segunda-feira, mas precisa estar ligada no GitHub: Settings → Advanced Security → Dependabot alerts e Dependabot security updates.

**Front** (`apps/web`, ADR-013): em outro terminal, `pnpm --filter web dev`, em `http://localhost:3000`. O Vite faz proxy de `/api` e `/health` para `http://localhost:3333`, mantendo **a mesma origem**, como em produção. Não habilite CORS para contornar isso.
- **Scripts:** `typecheck`, `lint`, `test` (Vitest, com testes de componente em jsdom), `e2e` (Playwright, §6.3), `build` (gera `apps/web/dist`, com hash nos arquivos de `dist/assets/`), `bundle:check` (orçamento do ADR-013 §2.12, sobre o `dist`), `gen:api` (tipos da API, abaixo) e `preview` (serve o `dist` em `:3000`, com o mesmo proxy).
- **Chamadas à API** (ADR-013 §2.4): só pelo cliente de `src/api/client.ts`, que cuida de CSRF, `X-Request-Id`, renovação da sessão e erros (`ApiError`). O ESLint recusa `fetch` fora de `src/api/`.
- **Contrato mudou na API** (rota, schema): rode `pnpm --filter @zartic360/api test openapi-file -u`, que regrava `apps/api/openapi.json`, depois `pnpm --filter web gen:api`, que regrava `apps/web/src/api/schema.d.ts`, e revise as duas diferenças no mesmo PR. A CI falha se algum dos dois estiver desatualizado.
- **Sessão e shell (F03):** o React cuida de `/login`, `/convite`, do bootstrap pelo `GET /api/auth/me`, do menu por escopo e do logout (`apps/web/README.md`, "Sessão, login e shell").
- **Sem legado:** os scripts clássicos da versão Sites e as pontes `window.Zartic*` saíram com a última F04 (ADR-013 §2.13). O ESLint recusa `window.Zartic*`, e `tests/no-legacy-globals.test.ts` confere o `index.html` e `public/`.
- **Rotas do app:** ficam em `src/app/routes.ts`. O proxy de produção só entrega o `index.html` nelas (§7.4), e `tests/caddy-routes.test.ts` falha se o `deploy/Caddyfile` divergir. Rota nova de primeiro nível muda os dois no mesmo PR.
- **Questionários** (`public/questionarios/`): em produção, só com sessão (§7.4). No dev server, abrem sem login.

**API dentro do Docker** (opcional, mais próximo de produção): `docker compose up -d --build api`.

**Resetar o ambiente local** (apaga os dados locais): `docker compose --profile app --profile s3 down -v` e apague `apps/api/uploads`; depois repita os passos 4 a 6.

---

## 4. Variáveis de ambiente

Definidas e validadas em `apps/api/src/config/env.ts`. **A API não inicia** se alguma estiver inválida, e o erro lista apenas nomes e motivos, nunca valores. Toda variável nova entra no schema **e** no `.env.example` no mesmo PR.

| Variável | Obrigatória | Padrão | Descrição |
|---|---|---|---|
| `NODE_ENV` | não | `development` | `development` \| `test` \| `production` |
| `HOST` / `PORT` | não | `0.0.0.0` / `3333` | Endereço de escuta |
| `LOG_LEVEL` | não | `info` | `fatal`…`trace`, `silent` |
| `PUBLIC_APP_URL` | **sim** | — | URL pública do sistema (ex.: `https://zartic360.empresa.local`). Usada na checagem de Origin e nos links de convite. **HTTPS em produção** |
| `CORS_ORIGINS` | não | vazio | Origens extras separadas por vírgula. Vazio = somente mesma origem (cenário padrão) |
| `TRUST_PROXY` | não | `loopback` | Proxy reverso confiável: `true`, nº de saltos ou IPs/CIDRs |
| `DATABASE_URL` | **sim** | — | `postgres://usuario:senha@host:5432/zartic360` |
| `DATABASE_POOL_MAX` | não | `10` | Conexões no pool |
| `DATABASE_STATEMENT_TIMEOUT_MS` | não | `15000` | Timeout por consulta |
| `REDIS_URL` | **sim em produção** | — | `redis://host:6379`. Sem ela (só dev/test), o cache fica em memória |
| `JWT_SECRET` | **sim** | — | ≥ 32 caracteres aleatórios. Trocar invalida todas as sessões |
| `JWT_ISSUER` | não | `zartic360-api` | Claim `iss` |
| `ACCESS_TOKEN_TTL_SECONDS` | não | `900` | Vida do access token (60–3600) |
| `REFRESH_TOKEN_TTL_SECONDS` | não | `1209600` | Vida deslizante do refresh (14 dias) |
| `SESSION_MAX_TTL_SECONDS` | não | `2592000` | Teto absoluto da sessão (30 dias) |
| `INVITE_TTL_SECONDS` | não | `259200` | Validade do convite (72 h) |
| `COOKIE_SECURE` | não | `true` em produção | Força `Secure` nos cookies. Produção recusa `false` |
| `INTEGRATION_VAULT_KEY` | **sim** | — | Base64 de 32 bytes para o cofre AES-256-GCM. **Nunca rotacionar sem recriptografar** `connection_secrets` |
| `AUVO_TIMEZONE` | não | `America/Sao_Paulo` | Fuso IANA das datas que o Auvo devolve sem fuso (agendamento, abertura, check-in) e dos filtros por dia de `GET /api/operations` |
| `STORAGE_DRIVER` | não | `local` | Onde ficam os arquivos (ADR-015): `local` (disco) ou `s3` (S3 compatível, para a nuvem) |
| `STORAGE_LOCAL_ROOT` | **sim com `local`** | — | Pasta raiz dos arquivos, criada se faltar. Dev: `./uploads`. Produção: caminho absoluto. No container, o `docker-compose.yml` força `/data/uploads` (volume `uploads-data`) |
| `S3_ENDPOINT` | não* | — | SeaweedFS (profile `s3`): `http://localhost:8333` (Compose: `http://seaweedfs:8333`). R2: `https://<conta>.r2.cloudflarestorage.com` |
| `S3_REGION` | não | `auto` | Região (R2 usa `auto`) |
| `S3_BUCKET` | **sim com `s3`** | — | Bucket de anexos |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | **sim com `s3`** | — | Credenciais do bucket |
| `S3_FORCE_PATH_STYLE` | não | `false` | `true` para o SeaweedFS |
| `RATE_LIMIT_MAX_PER_MINUTE` | não | `300` | Limite global por IP |
| `QUOTE_TEMPLATE_PATH` | não | — | Modelo do Excel de cotação (ADR-021). No container, sempre `deploy/templates/cotacao.xlsx`. Sem ele ou sem a senha, só a exportação em Excel responde 503 |
| `QUOTE_PASSWORD` | não | — | **Segredo.** Senha do modelo e dos arquivos exportados, com 8 caracteres ou mais |
| `METRICS_TOKEN` | não | — | Se definido, `/metrics` exige `Authorization: Bearer <token>` |

\* Com `s3`: obrigatório para SeaweedFS/R2, omitido apenas para AWS S3. Com `local`, todas as `S3_*` são ignoradas (e o `storage:migrate` as lê para o destino).

**Segredos em produção:** ficam fora do repositório e da imagem Docker, em arquivo `.env` com permissão `600` no servidor ou num gerenciador de segredos quando migrar para a nuvem.

**`.env` da raiz em produção** (lido pelo Compose; modelo na seção "Produção" do `.env.example`; roteiro no §7.4):

| Variável | Obrigatória | Padrão | Descrição |
|---|---|---|---|
| `POSTGRES_PASSWORD` | **sim** | — | Senha do dono das tabelas (migrations e backup). Só letras e números (`openssl rand -hex 32`) |
| `POSTGRES_APP_PASSWORD` | **sim** | — | Senha do papel `zartic_app`, com que a API conecta. Só letras e números |
| `API_VERSION` | **sim** | — | Tag da imagem `zartic360-api` (a versão da release) |
| `SITE_ADDRESS` | **sim** | — | Nome do site no certificado (ex.: `zartic360.empresa.local`) |
| `TLS_MODE` | não | `internal` | `internal` (CA própria do Caddy), `acme` (Let's Encrypt, exige o site acessível da internet) ou `files` (`deploy/certs/fullchain.pem` e `privkey.pem`) |
| `ACME_EMAIL` | com `acme` | — | Contato do certificado |
| `INTERNAL_NETWORKS` | não | `private_ranges` | CIDRs que acessam `/docs` e `/metrics` pelo proxy |
| `EDGE_SUBNET` / `EDGE_PROXY_IP` / `EDGE_IP_RANGE` | não | `172.31.250.0/29` / `.2` / `.4/30` | Rede proxy ↔ API, IP fixo do proxy (vira o `TRUST_PROXY`) e a faixa dos IPs automáticos. Troque se colidir com uma rede da empresa |
| `HTTP_PORT` / `HTTPS_PORT` | não | `80` / `443` | Portas publicadas pelo proxy (as únicas da pilha) |

---

## 5. Scripts principais

Execute na raiz com `pnpm --filter @zartic360/api <script>` ou dentro de `apps/api` com `pnpm <script>`.

| Script | O que faz |
|---|---|
| `dev` | API em modo watch (`tsx`), lendo `.env` |
| `build` | Compila para `dist/` |
| `start` | Executa `dist/main.js` (produção) |
| `typecheck` | `tsc --noEmit` |
| `lint` | ESLint (typescript-eslint, `no-console`) + regras de importação entre camadas (`eslint.config.js`) |
| `test` | Vitest (unitários + integração com PGlite). Não precisa de Docker. Projetos `unit` e `integration` (`-- --project integration`); a integração roda depois dos unitários, com no máximo 3 workers, sobre um banco migrado uma vez por execução (`test/integration/global-setup.ts`) |
| `test:watch` | Vitest em modo watch |
| `test:s3-staging` | Teste opcional dos anexos contra o R2 de homologação (§6.1). Fora do `test` e da CI padrão; sem as variáveis `S3_STAGING_*`, é pulado |
| `db:generate` | Gera uma nova migration a partir de `src/infra/db/schema/` (`-- --name descricao_curta`) |
| `db:check` | `drizzle-kit check`: confere a consistência de `migrations/` (snapshots e journal). Roda na CI |
| `db:migrate:dev` | Aplica as migrations pendentes (dev, via `tsx`) |
| `db:migrate` | Aplica as migrations pendentes a partir do build (produção/CI) |
| `owner:create` | Cria a organização + proprietário e imprime o link de convite |
| `user:reinvite` | Reemite o link de acesso de um usuário (`-- --email <e-mail>`) e revoga os anteriores (RF-15, ADR-016). Para convidado com link vencido (inclusive o proprietário) ou usuário ativo que esqueceu a senha: o link define uma senha nova e encerra todas as sessões. Usuário suspenso precisa ser reativado antes |
| `service-account:create` | Cria uma conta de serviço com escopos e imprime a chave **uma única vez**. Mesmo caso de uso de `POST /api/admin/service-accounts`, que é o caminho normal depois da implantação |
| `storage:migrate` | Copia todos os arquivos entre drivers, mantendo as chaves, e confere tamanho e SHA-256 (`-- --from local --to s3 [--dry-run]`). Não apaga nem sobrescreve: relata divergências e sai com código 1. Roteiro no §7.5 |
| `auvo:ticket-fields` | Decisão D3 (mapeamento dos chamados): lê os chamados de uma competência no Auvo, com a credencial gravada, e imprime a estrutura dos campos (tipos, preenchimento, formato das datas e contagem de `true`/`false`; chaves com espaço, `@` ou muitos dígitos, e as de mapas por login, aparecem como `<chave>`; um nome ou login de uma palavra num objeto pequeno aparece como campo). Textos e números só aparecem em campos de opção, como prioridade, situação, tipo e SLA, e nos rótulos dos campos personalizados, e só os repetidos em 3 chamados ou mais (regras em `docs/spec/auvo-atendimentos.md`, RN-27): `-- --period AAAA-MM [--pages <1 a 40, padrão 3>] [--org <uuid>]`. Somente leitura no Auvo e no banco. No servidor: `deploy/compose.sh --profile app run --rm api node dist/cli/auvo-ticket-fields.js --period AAAA-MM`. Antes de compartilhar, copie só a tabela (a partir de "Chamados do Auvo"; a linha de log em JSON fica de fora) e confira cada valor e cada nome de campo, em especial nas descrições de situação e de tipo de pessoa. A saída do contêiner também fica no journal do servidor, como os logs da API |
| `import:d1` | Migra o export do D1 da versão Sites para o PostgreSQL (SPEC §11): `-- --file <export> --org-name "<nome>" --out-dir <pasta> [--active-selections <arquivo>] [--dry-run]`. Idempotente; imprime o relatório de validação e sai com código 1 em qualquer divergência. Roteiro no §7.6 |

### 5.1 Fluxo para mudar o banco
1. Edite `apps/api/src/infra/db/schema/*.ts` seguindo as convenções de `AGENTS.md §4.3`.
2. `pnpm --filter @zartic360/api db:generate -- --name add_customer_tags`.
3. **Leia o SQL gerado** em `apps/api/migrations/`. Renomeações de coluna aparecem como drop + add: corrija para `RENAME` antes de commitar.
4. `db:migrate:dev` e rode os testes.
5. Mudanças destrutivas (drop de coluna/tabela) vão em duas versões: primeiro o código para de usar a coluna; na versão seguinte, a migration remove.

---

## 6. Testes

```bash
pnpm --filter @zartic360/api test                 # tudo
pnpm --filter @zartic360/api test auth             # filtra por nome de arquivo
pnpm --filter @zartic360/api test --coverage       # cobertura (v8)
```

Sem `--` antes do filtro: o pnpm 12 repassa o `--` ao Vitest, que então ignora o filtro e roda tudo.

- **Unitários** (`src/**/*.test.ts`): fakes de repositório e portas, relógio fixo. Rodam em milissegundos.
- **Integração** (`test/integration/`): PostgreSQL em memória (PGlite) com as migrations reais + `app.inject()`. Não depende do Docker.
- **Contrato do armazenamento** (`test/contracts/`): a mesma suíte roda contra o driver local (pasta temporária) e, com `S3_TEST_*`, contra um S3 (§6.2). Inclui tentativas de *path traversal*.
- Nunca use credenciais reais do Auvo em testes; o cliente Auvo recebe um `fetch` falso.

Front: `pnpm --filter web test` (Vitest) e `pnpm --filter web e2e` (§6.3).

### 6.1 Teste opcional de anexos contra o R2 de homologação (B07)

Confere o armazenamento de anexos contra o Cloudflare R2 real: upload, download e remoção pela porta `ObjectStorage`. Dev e produção usam o disco (ADR-015), e o R2 é o destino provável da migração para a nuvem; o comportamento S3 dele pode diferir do SeaweedFS.

- **Fora do `pnpm test` e da CI padrão.** Rode sob demanda, antes de releases que mexem em anexos, ou num job manual da CI com segredos próprios.
- **Só roda com as variáveis definidas.** Sem elas, o teste é pulado:

| Variável | Exemplo |
|---|---|
| `S3_STAGING_ENDPOINT` | `https://<conta>.r2.cloudflarestorage.com` |
| `S3_STAGING_BUCKET` | bucket **de homologação**, nunca o de produção |
| `S3_STAGING_ACCESS_KEY_ID` / `S3_STAGING_SECRET_ACCESS_KEY` | token R2 com acesso só a esse bucket |
| `S3_STAGING_REGION` | `auto` (opcional) |
| `S3_STAGING_FORCE_PATH_STYLE` | `false` (opcional; `true` só se o endpoint exigir) |

```bash
# PowerShell: $env:S3_STAGING_ENDPOINT='...'; ...  (nunca grave essas credenciais em arquivo versionado)
pnpm --filter @zartic360/api test:s3-staging
```

- O teste grava só objetos fictícios sob `test/<id-aleatório>/` e os apaga ao final, mesmo em caso de falha. Ele recusa rodar se `S3_STAGING_BUCKET` for igual ao `S3_BUCKET` do ambiente.
- Arquivo: `test/s3-staging/attachments.s3-staging.test.ts`, com configuração própria (`vitest.s3-staging.config.ts`). Roda a suíte de contrato (`describeObjectStorageContract`, §6.2) e confere o que é próprio do S3: o `Content-Type` gravado volta igual no `get`.

### 6.2 Contrato do armazenamento contra um S3 (opcional)

A parte S3 de `test/contracts/object-storage.contract.test.ts` só roda com as variáveis abaixo. Sem elas, é pulada e o `pnpm test` cobre só o driver local. Para usar o SeaweedFS local:

```bash
docker compose --profile s3 up -d seaweedfs seaweedfs-init
# bash; no PowerShell: $env:S3_TEST_ENDPOINT='http://localhost:8333'; ... (uma variável por comando)
S3_TEST_ENDPOINT=http://localhost:8333 S3_TEST_BUCKET=zartic360-files \
S3_TEST_ACCESS_KEY_ID=zartic S3_TEST_SECRET_ACCESS_KEY=zartic-s3-dev \
  pnpm --filter @zartic360/api test contracts
```

| Variável | Padrão | Descrição |
|---|---|---|
| `S3_TEST_ENDPOINT` | — | Endpoint S3 (omitir só para AWS S3) |
| `S3_TEST_BUCKET` | — | Bucket de teste (nunca o de produção) |
| `S3_TEST_ACCESS_KEY_ID` / `S3_TEST_SECRET_ACCESS_KEY` | — | Credenciais desse bucket |
| `S3_TEST_REGION` | `us-east-1` | Região |
| `S3_TEST_FORCE_PATH_STYLE` | `true` | Endereçamento por caminho (SeaweedFS) |

Os objetos ficam sob `test/<id-aleatório>/` e são apagados no final.

### 6.3 E2E do front (Playwright, F03 e F07)

As telas num navegador real, contra a API local: os módulos, a sessão (em Chromium, Firefox e WebKit), a sincronização com um Auvo simulado e a acessibilidade (axe). `pnpm --filter web e2e` precisa do Docker: sobe um PostgreSQL, um Redis e o Auvo simulado só para o teste, com os dados em memória, e derruba tudo no fim. O banco de desenvolvimento nunca é usado. Portas, projetos e como rodar uma parte: `apps/web/README.md`, seção "E2E".

---

## 7. Fluxo de Git e Pull Request

### 7.1 Branches
- `main` é protegida e sempre implantável. Só recebe a `Developer` (release) ou um hotfix. Push direto é proibido.
- `Developer` é a branch de integração, também protegida: recebe as branches de trabalho e acumula o que vai para a próxima release.
- Branches curtas (até ~3 dias) a partir da `Developer`, que voltam para ela:

| Prefixo | Uso | Exemplo |
|---|---|---|
| `feat/` | Funcionalidade | `feat/admin-invitations` |
| `fix/` | Correção | `fix/refresh-race-409` |
| `refactor/` | Sem mudar comportamento | `refactor/customers-repository` |
| `chore/` | Build, deps, CI | `chore/bump-fastify` |
| `docs/` | Documentação, spec, ADR | `docs/adr-002-job-queue` |
| `test/` | Apenas testes | `test/isolation-customers` |

- **Fluxo:** branch de trabalho (`feat/…`, `fix/…`, …) → PR para a `Developer` → PR de release `Developer` → `main`.
- **Hotfix** (correção urgente em produção): `fix/…` a partir da `main`, com PR direto para a `main`. Logo depois do merge, a `main` é mergeada na `Developer`, para as duas não divergirem.

### 7.2 Commits — Conventional Commits
```
<tipo>(<escopo>): <resumo no imperativo, minúsculo, ≤ 72 caracteres>

[corpo opcional: por quê, não como]

[rodapé: Refs #123 | BREAKING CHANGE: ...]
```
Tipos: `feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `chore`, `ci`, `build`. Escopos: `api`, `web`, `auth`, `access`, `db`, `customers`, `operations`, `reports`, `processes`, `recruitment`, `infra`, `docs`.

Exemplo: `feat(auth): rotate refresh token and revoke family on reuse`

### 7.3 Pull Request
1. Atualize a branch com a de destino (`git rebase origin/Developer`; no hotfix, `origin/main`) e rode **localmente**: `typecheck`, `lint`, `test`.
2. Abra o PR com título no padrão Conventional Commits e preencha:

```markdown
## O que muda
<resumo e motivação; link para RF/RN em docs/spec/ ou no SPEC.md>

## Como testar
<passos ou testes automatizados que cobrem>

## Impacto
- [ ] Migration de banco (descrever e se é reversível)
- [ ] Contrato de API alterado (front ajustado no mesmo PR?)
- [ ] Nova variável de ambiente (.env.example atualizado)
- [ ] Nova dependência (justificativa)

## Checklist (AGENTS.md §6)
<!-- Item que não se aplica: troque "- [ ]" por "- N/A: <motivo>", sem marcar a caixa. -->
- [ ] typecheck · lint · test verdes
- [ ] config.access com menor escopo suficiente; consultas filtram organization_id
- [ ] Auditoria das ações sensíveis; nenhum segredo em log/resposta
- [ ] Especificação (docs/spec/ ou SPEC.md) e ADR atualizados quando aplicável; fragmento em docs/changelog/unreleased/

## Revisão independente
Área sensível (item 4: autenticação, autorização, criptografia, sessão e cookies do front, migrations destrutivas, dados de produção)? sim / não
Se sim, obrigatório antes do merge:
- [ ] Relatório em `docs/reviews/<AAAA-MM-DD>-<branch>.md`, com link aqui e o commit revisado
- [ ] Revisão da branch inteira (`origin/Developer...HEAD`; no hotfix, `origin/main...HEAD`), feita por uma sessão nova
- [ ] Achados altos e médios corrigidos antes de abrir o PR; cada um dos outros corrigido ou justificado
- [ ] Commits feitos depois do revisado listados, com o motivo de não precisarem de nova revisão
```

3. **CI obrigatório** (bloqueia o merge): install com lockfile congelado, `typecheck`, `lint`, `test`, `drizzle-kit check` (migrations consistentes), varredura das dependências de produção da API e do front (`pnpm --filter <pacote> audit --prod --audit-level moderate`), no front também `build`, o orçamento de bundle (`bundle:check`, ADR-013 §2.12) e a lista de rotas do app contra o `deploy/Caddyfile` (no `test`), build da imagem Docker da API e do `dist` do front pelo mesmo Dockerfile do deploy, e a configuração de produção (`docker compose config` do `compose.prod.yml`, `caddy validate` nos três modos de TLS, uploads montados só na API e `shellcheck` dos scripts de `deploy/`). E o E2E com acessibilidade (job `e2e`: Playwright com PostgreSQL, Redis e Auvo simulado de `apps/web/e2e/compose.yml`). Pipeline: `.github/workflows/ci.yml` (jobs `api`, `web`, `image`, `deploy` e `e2e`). Roda em todo PR e nos pushes para a `main` e a `Developer`; na proteção das duas, marque os cinco jobs como obrigatórios. O `e2e` pode ser obrigatório sempre: num PR que não toca `apps/web`, `apps/api`, as dependências ou a própria CI, ele termina verde sem rodar os cenários.
4. **Revisão:** todo PR precisa de 1 aprovação humana. Se tocar em **área sensível** (autenticação, autorização, criptografia, sessão e cookies do front (cliente HTTP), migrations destrutivas ou dados de produção), precisa também de uma **revisão independente** feita por uma sessão nova do agente de IA, com o relatório anexado ao PR **antes** da aprovação humana.
   - **Sessão nova:** sem o histórico da sessão que escreveu o código. Ela recebe só o diff do PR (`git diff origin/Developer...HEAD`; no hotfix, `origin/main`), o `AGENTS.md`, o `SPEC.md`, os arquivos de `docs/spec/` dos módulos tocados e os ADRs que o diff toca.
   - **O que ela confere:** defeitos de correção e de segurança, com atenção à área sensível tocada, e o checklist do `AGENTS.md` §6 item a item.
   - **Relatório:** arquivo `docs/reviews/<AAAA-MM-DD>-<branch>.md`, commitado na própria branch, com link no PR (seção "Revisão independente" do modelo do item 2). Traz o commit revisado, cada achado com arquivo, linha e gravidade, e o que ficou fora da revisão. Sem achados, o relatório diz isso.
   - **Achados:** os de gravidade alta ou média são corrigidos antes de abrir o PR. Cada um dos outros é corrigido num commit novo ou justificado, numa seção do autor no fim do relatório ou no PR. Se a correção mexer na área sensível, uma nova sessão revisa de novo o último commit.
   - **Aprovação humana:** vem depois do relatório e confere que cada achado foi corrigido ou justificado.
   - **Mantenedor único:** o GitHub não aceita a aprovação de quem abriu o PR. Por isso a proteção da `Developer` e da `main` exige a CI (item 3), mas não um número de aprovações. A aprovação humana é uma revisão do mantenedor no PR, do tipo *Comment*, que diz "Aprovado" e o commit aprovado. O merge só acontece depois dela. Se entrar uma segunda pessoa no projeto, volta a valer a aprovação pelo GitHub, e a revisão independente continua obrigatória nas áreas sensíveis.
5. **Merge:**
   - branch de trabalho → `Developer`: *squash and merge*. A mensagem final segue Conventional Commits. A branch é apagada após o merge;
   - `Developer` → `main` (release) e `main` → `Developer` (depois de hotfix): *merge commit*, nunca squash. Com squash, as duas branches divergem e cada release volta a dar conflito;
   - nas áreas sensíveis (item 4), o merge só acontece com os quatro itens da seção "Revisão independente" do modelo marcados e com a aprovação humana registrada.
6. Código gerado por agente de IA passa pelo mesmo fluxo e pela mesma revisão humana. A revisão independente do item 4 complementa a aprovação humana, nunca a substitui, e a sessão que escreveu o código não revisa o próprio PR.

### 7.4 Versões e implantação
- Tags SemVer em `main` (`api-v0.2.0`). Changelog gerado a partir dos commits.
- **Versão do `SPEC.md`** (`AGENTS.md` §2.4): a branch de trabalho não toca no número nem no changelog do `SPEC.md`.
  - **Fragmento:** a branch que muda a especificação descreve a mudança em `docs/changelog/unreleased/<branch>.md`, com o nome da branch trocando `/` por `-` (`feat/processes` → `feat-processes.md`). O arquivo tem só itens de lista, no estilo do changelog. Cada branch tem o seu arquivo, então duas branches nunca editam o mesmo trecho.
  - **Release** (PR `Developer` → `main`): o último commit na `Developer` junta os fragmentos numa versão nova no changelog do `SPEC.md`, atualiza a linha "Versão da spec" e apaga os fragmentos. O `.gitkeep` fica, para a pasta e o link do `SPEC.md` continuarem existindo. Minor quando algum fragmento muda requisito, regra, modelo ou contrato; patch para correção de texto. Os itens seguem a ordem em que as branches entraram na `Developer`, que este comando lista: `git log --first-parent --diff-merges=first-parent --diff-filter=A --reverse --format=%h --name-only origin/main..origin/Developer -- docs/changelog/unreleased/`. Uma release pode reunir várias branches numa versão só.
  - **Hotfix:** quem faz o merge transforma o fragmento do hotfix na versão nova, no último commit do PR, já atualizado com a `main`.
  - Assim duas branches nunca disputam o mesmo número.
#### Implantação no servidor (B11)
A produção usa `docker-compose.yml` + `deploy/compose.prod.yml`, nunca o override de desenvolvimento. `deploy/compose.sh <args>` é o atalho com os dois arquivos (ex.: `deploy/compose.sh ps`). Peças:

| Peça | Arquivo | O que faz |
|---|---|---|
| Proxy | `deploy/Caddyfile` (serviço `caddy`) | TLS, HSTS, `/api`, `/health` e `/docs` para a API; o resto para o front estático. `/docs` e `/metrics` só da rede interna (`INTERNAL_NETWORKS`); de fora, 404. Timeout de 15 min só na sincronização do Auvo (`/api/integrations/auvo/sync`, síncrona até a fila do RF-34); 2 min nas demais |
| Front | `apps/web/dist`, montado somente leitura no `caddy` | Build estático (ADR-013 §2.2), gerado pelo `deploy.sh`. O `index.html` só nas rotas do app (`/`, `/login`, `/convite`, `/<módulo>` e `/<módulo>/*`, lista em `apps/web/src/app/routes.ts`); qualquer outro caminho é arquivo ou 404. `/assets/*` com cache de um ano (`immutable`), o resto com `no-cache`. `/questionarios/*` só com sessão: o Caddy consulta `GET /api/auth/me` (`forward_auth`) e, sem sessão, redireciona para `/login?next=<página>` |
| API | `compose.prod.yml` (serviço `api`) | Imagem `zartic360-api:<API_VERSION>`, conecta como `zartic_app` (sem DDL e sem `UPDATE`/`DELETE` em `audit_log`). `TRUST_PROXY` = IP fixo do proxy na rede `edge` (`EDGE_PROXY_IP`): só o Caddy define o IP do cliente, que é a chave do rate limit |
| Migrations | serviço `migrate` (profile `tools`) | Roda com o dono das tabelas (`POSTGRES_USER`), antes da nova versão, nunca no boot das réplicas |
| Papel do banco | `deploy/db/app-role.sql` + `deploy/db/provision-app-role.sh` | Cria/atualiza `zartic_app` e define a senha (`POSTGRES_APP_PASSWORD`). Idempotente; roda depois de toda migration (tabelas novas recebem os privilégios padrão, e o script reaplica a restrição da auditoria) |
| Implantação | `deploy/deploy.sh` | Confere `.env` (600) → build da imagem → build do front num container (`apps/web/Dockerfile`, para `apps/web/dist.new`; sem Node no servidor) → backup → migrations → papel → sobe → espera o health → publica o front (`dist` vira `dist.previous`, `dist.new` vira `dist`) e recria o proxy → smoke test |
| Smoke test | `deploy/smoke-test.sh` | HTTP→HTTPS, health, HSTS, `/api/auth/me` 401 com `no-store`; rotas do app (`/`, `/login`, `/convite`, um módulo e uma sub-rota) com o `index.html` e `no-cache`, um arquivo de `/assets/` com `immutable`, caminho desconhecido e `/.vite/manifest.json` → 404; `/questionarios/…` sem sessão → 302 para `/login?next=…`; `/uploads/…`, `/data/uploads/…` → 404 e uma chave real de `process_files` fora de `/api` → `index.html` do app (a chave começa por `processes/`, rota do app), nunca o arquivo; `/docs` e `/metrics` da rede interna |

**Regra: nunca servir `/data/uploads` pelo proxy.** O volume `uploads-data` é montado **só** no serviço `api`; nem o proxy nem o front o montam, e o Caddyfile não tem `file_server`/`root` apontando para ele (a CI confere as duas coisas). Todo download passa por `GET /api/processes/files/{fileId}`, com escopo e organização.

**Primeira instalação** (servidor Linux com systemd, Docker Engine e Compose v2; ensaiada de ponta a ponta em 2026-12-11, ver o fim desta seção):
1. Clone o repositório no servidor (ex.: `/opt/zartic360`) e faça checkout da tag da release.
2. `.env` da raiz a partir do `.env.example` (seção "Produção"): senhas com `openssl rand -hex 32` (`POSTGRES_PASSWORD`, `POSTGRES_APP_PASSWORD`), `API_VERSION` = versão da tag, `SITE_ADDRESS`, `TLS_MODE` (`internal`, `acme` ou `files` com o certificado da CA da empresa em `deploy/certs/`) e `INTERNAL_NETWORKS`. `apps/api/.env` a partir do `apps/api/.env.example`, com `NODE_ENV=production`, `PUBLIC_APP_URL=https://<SITE_ADDRESS>`, `JWT_SECRET` e `INTEGRATION_VAULT_KEY` novos. `chmod 600` nos dois. `DATABASE_URL`, `REDIS_URL`, `TRUST_PROXY` e `STORAGE_LOCAL_ROOT` vêm do Compose.
3. `deploy/ops.env` a partir do `deploy/ops.env.example` (backup, cópia externa e canal de alerta), também com `chmod 600`.
4. Logs (§7.9): `cp deploy/logging/journald-zartic360.conf /etc/systemd/journald.conf.d/zartic360.conf && systemctl restart systemd-journald`.
5. `deploy/deploy.sh --first-install` (sem backup prévio, porque ainda não há dados). O smoke test do fim acessa o `SITE_ADDRESS`, então o nome precisa resolver no próprio servidor (DNS ou `127.0.0.1 <SITE_ADDRESS>` no `/etc/hosts`). Com `TLS_MODE=internal`, rode `CURL_OPTS=-k deploy/deploy.sh --first-install`; vale também para as atualizações. Depois, `docker builder prune -f` libera as sobras do build.
6. Proprietário: `deploy/compose.sh exec api node dist/cli/create-owner.js --org "<organização>" --name "<nome>" --email <e-mail>` e envie o link por canal seguro.
7. Rotinas: `cp deploy/cron/zartic360 /etc/cron.d/zartic360` (troque `/opt/zartic360` se o caminho for outro): backup diário (§7.7), alerta de disco a cada 15 min (§7.8) e lembrete mensal do teste de restauração.
8. Com `TLS_MODE=internal`, instale o certificado raiz do Caddy em cada computador, uma vez (ver "Certificado nos computadores", abaixo).
9. De uma máquina **fora** da rede interna: `curl -sk -o /dev/null -w '%{http_code}' https://<SITE_ADDRESS>/docs` e `/metrics` → `404`.

**Certificado nos computadores (`TLS_MODE=internal`):** o Caddy assina o certificado do site com uma CA própria, que os navegadores não conhecem; sem ela, aparece "Não seguro".
- No servidor: `deploy/compose.sh exec -T caddy cat /data/caddy/pki/authorities/local/root.crt > /root/zartic360-ca.crt`. Distribua só o `root.crt`, **nunca** o `root.key`.
- Windows, no Prompt de Comando como administrador: `certutil -addstore -f Root zartic360-ca.crt`.
- Linux: importe no navegador, como autoridade confiável para sites (Chrome: `chrome://certificate-manager`; Firefox: Certificados → Autoridades).
- Cada computador também precisa resolver o `SITE_ADDRESS` para o IP do servidor (DNS da rede ou arquivo `hosts`), e esse IP deve ser fixo.
- O certificado do site vale 12 horas, e o Caddy o renova sozinho; o raiz vale cerca de 10 anos. Apagar o volume `caddy-data` cria um raiz novo, que precisa ser instalado de novo em todos os computadores.

**Modelo do Excel de cotação (ADR-021):** sem ele, a exportação em Excel responde 503; o resto funciona.
1. Copie o modelo da empresa, com a senha dele, para `deploy/templates/cotacao.xlsx`, e rode `chmod 644 deploy/templates/cotacao.xlsx` (a API lê a pasta como outro usuário, e o arquivo já tem senha).
2. Ponha a senha em `QUOTE_PASSWORD`, no `apps/api/.env`, e recrie a API: `deploy/compose.sh up -d api`.
3. No Catálogo, escolha o "Bloco na cotação" de cada categoria e exporte um projeto para conferir.
- **Trocar o modelo:** substitua o arquivo; vale na exportação seguinte. As linhas e os títulos dos blocos precisam ser os mesmos: se mudarem, a exportação responde 503 e o log `quote_template_failed` diz quais células. Aí é preciso ajustar o `quote-sheet.ts`.
- **Trocar a senha:** salve o modelo com a senha nova e mude o `QUOTE_PASSWORD`. Os arquivos já exportados continuam com a antiga.
- O modelo não entra no backup diário: guarde uma cópia fora do servidor.

**Atualização:** checkout da nova tag, `API_VERSION` nova no `.env` e `deploy/deploy.sh`. Confira que o checkout funcionou antes de seguir (`git describe --tags` mostra a tag): se ele falhar, por exemplo porque a tag ainda não foi enviada ao GitHub, o script reimplanta o código antigo com o número novo, e o smoke test passa. Para corrigir, faça o checkout certo e rode com `--replace-version`. Sem tag (servidor que segue a `Developer`), ponha o commit na versão, ex.: `API_VERSION=0.13-a85d578`: o script recusa uma versão que já existe de outro commit, porque refazê-la apagaria a imagem do rollback (`--replace-version` força). O backup antes da migration faz parte do script; se ele ou o build do front falharem, nada é implantado. **Rollback:** volte o `API_VERSION` e rode `deploy/compose.sh --profile app up -d api`; as migrations são compatíveis com a versão anterior (ADR-002), salvo as exceções abaixo. O front anterior fica em `apps/web/dist.previous`: `mv apps/web/dist apps/web/dist.failed && mv apps/web/dist.previous apps/web/dist && deploy/compose.sh --profile app up -d --wait --no-deps --force-recreate caddy`. Um front reprovado no smoke test não vira `dist.previous`. Restaure o backup (`deploy/restore.sh`, §7.7) só se a migration estragar dados.
- **Rollback para uma versão até a 0.15.0 (migration `0020`):** funciona sem ajuste. No histórico, a tela antiga mostra o Excel Gold ou Premium como PDF.
- **Rollback para uma versão anterior à 0.14.0 (migrations `0017` a `0019`):** a API antiga sobe e lê os dados, mas dá erro ao cadastrar fornecedor e ao incluir item em projeto, porque não preenche as colunas novas obrigatórias (`suppliers.code_year` e `code_seq`; `project_items.unit_cost` e `markup_millis`). Também dá erro ao ler oferta ou item sem código do fornecedor, que a tabela de preços geral pode criar. Prefira corrigir e subir uma versão nova. Voltar ao backup de antes da migration (§7.7) perde o que foi gravado depois dele.
- **Rollback para uma versão anterior ao catálogo (migration `0012`):** a API antiga recusa os módulos de permissão que não conhece, e dão 500 o login e a renovação da sessão de quem não é proprietário, e a lista de usuários para todos. O login do proprietário funciona, então não serve de teste. Depois de voltar o `API_VERSION`, rode `deploy/compose.sh exec -T postgres sh -c 'psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB"' <<< "UPDATE users SET permissions = permissions - 'catalog' - 'projects';"`. As permissões de Catálogo e Projetos já concedidas se perdem e precisam ser dadas de novo quando a versão nova voltar. O mesmo erro aparece por instantes na atualização, entre a migration e a troca da API: faça fora do horário de uso.
- **Versões até a B11:** o Caddy montava `WEB_ROOT` (a página provisória de `deploy/web-placeholder`). A variável não existe mais; se ainda estiver no `.env` do servidor, apague a linha. Ela não tem efeito.

**Ensaio de ponta a ponta (2026-12-11, Docker Desktop, projeto `zartic360-b11`, portas 8080/8443, `TLS_MODE=internal`):** `deploy.sh --first-install` OK; proprietário criado e convite aceito; processo com um PDF anexado e baixado pela API (200, `no-store`); smoke test OK, inclusive com a chave real; `X-Forwarded-For` forjado pelo cliente ignorado (o 11º login no mesmo minuto deu 429); de fora de `INTERNAL_NETWORKS`, `/docs`, `/docs/json` e `/metrics` deram 404; só o Caddy publica portas. No Docker Desktop, o driver de log foi trocado por `local` (lá não há journald) e o IP do cliente visto pelo proxy é o gateway da rede Docker; no Linux, a porta publicada preserva o IP real.

**Ensaio de ponta a ponta (2026-12-23, Linux com systemd, Docker 29, projeto `zartic360-ensaio`, portas 8080/8443, `TLS_MODE=internal`):** o primeiro com o front da F01 em diante. Achou dois erros que impediam a implantação, corrigidos: o `Dockerfile` do front não copiava o `csp.ts`, e a pasta do front saía com permissão 700, que o Caddy não lê quando quem implanta não é o root (403 em todas as telas). Depois da correção, instalação do zero, atualização de versão (com backup antes) e volta à versão anterior OK, com o smoke test inteiro em cada uma; convite aceito, login, nove telas e dois questionários no navegador sem erro no console, com a CSP do Caddy; anexo enviado e baixado com os mesmos bytes; backup restaurado (§7.7); alerta de disco disparado. Sem dados reais, sem cópia externa e sem acesso de outra máquina.

**Instalação de teste no servidor (2026-12-23, Debian, SSD de 32 GB, `TLS_MODE=internal`):** feita pelo mantenedor com a `Developer`. Smoke test OK, dados do Auvo baixados, acesso por várias máquinas da rede, IP real do computador nos logs da API, certificado raiz importado e backup restaurado (§7.7). Uso do disco: 2,7 GB. Sem cópia externa do backup.

**Ensaio da restauração (2026-12-25, projeto temporário, dados fictícios):** backup de antes da migration `0016` restaurado com a versão anterior e com a nova (que migrou de novo); dump cortado desfeito sem alterar o banco; Redis parado (0,03 s por requisição) e travado (2 s).

**Testes dos scripts:** `deploy/test/ops-scripts.test.sh` (roda na CI) cobre o backup, a retenção, a cópia externa e os alertas, sem Docker. O `restore.sh` e o `deploy.sh` precisam de um ensaio num projeto Compose separado (`COMPOSE_PROJECT_NAME`) quando mudarem.

### 7.5 Migrar os arquivos para S3 (nuvem, ADR-015)
Gatilhos: mais de uma réplica da API, migração para a nuvem ou arquivos acima da capacidade do servidor. As chaves não mudam, então o banco não muda.
1. Inclua as `S3_*` do destino no `.env` da API, sem mudar o `STORAGE_DRIVER`: com `local`, elas são ignoradas pela API.
2. Simule: `deploy/compose.sh --profile app run --rm api node dist/cli/storage-migrate.js --from local --to s3 --dry-run`.
3. Copie, com a API no ar, rodando o mesmo comando sem `--dry-run`. Repetir é seguro, porque o que já está idêntico é pulado.
4. Numa janela curta sem uploads (`deploy/compose.sh stop api`), rode de novo e confirme `Divergências: 0`.
5. Troque para `STORAGE_DRIVER=s3`, suba a API (`up -d api`) e confira `/health/ready`.
6. Guarde o volume `uploads-data` até um ciclo de backup validado no S3; só então remova-o.

### 7.6 Migração da versão Sites: não se aplica
A versão Sites nunca foi usada (confirmado pelo mantenedor em 2026-12-23): não há D1 nem anexos no R2 para migrar. O sistema começa com o banco vazio, e clientes e atendimentos vêm do Auvo. O CLI `import:d1` (SPEC §11) continua no repositório, sem uso, até a decisão D14 do painel.

### 7.7 Backup e restauração (RNF-09, ADR-015)
`deploy/backup.sh` (cron diário às 03:15, `deploy/cron/zartic360`), configurado em `deploy/ops.env`:
1. `pg_dump` (formato custom) e, **logo depois**, o `tar` do volume `uploads-data`, montado **somente leitura** num container temporário sem rede, preservando dono e permissões (`node`, `0700`/`0600`). Nessa ordem, todo registro do dump tem o arquivo na cópia, porque o arquivo é gravado antes da linha em `process_files`, `article_files` ou `project_photos`. Um arquivo enviado durante a cópia não invalida o backup.
2. Os dois artefatos ficam na mesma pasta `BACKUP_DIR/<carimbo UTC>/` (`db.dump`, `uploads.tar.gz`, `SHA256SUMS`). A pasta só aparece completa: o backup é escrito numa `.parcial-*` e renomeado no fim.
3. Cópia fora do servidor por `rsync` para `BACKUP_REMOTE` (outro host por SSH ou um NAS montado) e retenção de 14 dias (`RETENTION_DAYS`) nos dois lugares, também quando o backup falha. Os 3 mais recentes (`BACKUP_MIN_KEEP`) ficam sempre. Sem espaço para o tamanho do último backup mais 1 GiB (`BACKUP_FREE_MARGIN_MB`), ele falha e alerta antes de encher o disco do banco.
4. Saída 0 = ok; 2 = backup local feito, mas sem cópia externa (alerta de aviso); 1 = falhou (alerta crítico). A saída vai para o journald (`journalctl -t zartic360-cron`).

**Destino externo:** com o NAS montado (ou no outro host), crie uma vez o arquivo marcador: `touch <destino>/.zartic360-backups`. Sem ele a cópia é recusada, porque um NAS desmontado viraria uma pasta no próprio servidor. A cópia só acrescenta: um servidor reinstalado, com a pasta local vazia, não apaga o histórico de fora. A cópia não é cifrada; o destino precisa ter acesso restrito.

**Restauração em produção** (desastre ou migration que estragou dados): `deploy/restore.sh <pasta do backup>`.
1. **Antes**, confira a `API_VERSION` do `.env`: é ela que sobe, e as migrations dela rodam sobre o banco restaurado. Se foi uma migration que estragou os dados, volte para a versão anterior.
2. O script confere o `SHA256SUMS`, pede para digitar o nome do backup, para a API e guarda uma cópia do estado atual em `BACKUP_DIR`.
3. O banco é restaurado numa transação só: se falhar, fica como estava. Depois vêm os arquivos, as migrations, o papel `zartic_app`, a limpeza do cache e o encerramento das sessões. Quem estava no sistema precisa entrar de novo em até 15 min.
4. No fim, confira o que ele lista: usuários suspensos e permissões mudadas depois do backup voltam ao que eram. Se a `API_VERSION` voltou, volte também o front (§7.4, Rollback).

Se parar no meio (falha, Ctrl+C ou queda do SSH), a mensagem diz em que etapa. **Só se ela disser "nada foi alterado"**, `deploy/compose.sh --profile app up -d api` põe a API de volta. Nos outros casos, não suba a API: corrija a causa e rode de novo com `RESTORE_SKIP_COPY=1`. Use essa opção também com o disco cheio ou o banco já perdido.

**Servidor novo:** instale antes com `deploy/deploy.sh --first-install` (cria a imagem e o volume) e depois restaure. Os dois `.env` **não entram no backup**: guarde uma cópia em lugar seguro, fora do servidor. Sem a `INTEGRATION_VAULT_KEY` original, as credenciais do Auvo restauradas não abrem e precisam ser cadastradas de novo. Evite restaurar às 03:15, horário do backup.

**Não use `pg_restore --clean`** (o roteiro que estava aqui até 2026-12-25): com um backup anterior a uma migration, ele falha no meio e deixa o banco incompleto.

**Teste de restauração mensal** (lembrete no dia 1, pelo cron): `deploy/restore-test.sh <pasta do backup>`, de preferência em outra máquina com Docker e a imagem da API (`RESTORE_API_IMAGE=zartic360-api:<versão>`). Ele sobe um PostgreSQL, um Redis e a API **isolados** (rede interna própria, segredos descartáveis, nada da produção), restaura o dump e o volume, espera o `/health/ready` 200 e confere que há organização e usuário no banco, e que **todo** `object_key` de `process_files`, `article_files` e `project_photos` (e as miniaturas) existe no volume restaurado, com o tamanho registrado, o dono e o modo. Tudo é removido no fim. Registre o resultado na tabela:

| Data | Backup | Onde | Ready | Anexos (registros / sem arquivo) | Permissões (raiz / arquivo) | Duração | Resultado |
|---|---|---|---|---|---|---|---|
| 2026-12-11 | `20261211T231803Z` (ensaio B11, dados fictícios) | Docker Desktop, máquina de desenvolvimento | 200 | 1 / 0 | `1000:1000 700` / `1000:1000 600` | 17 s | OK |
| 2026-12-23 | `20261223T171952Z` (ensaio local, dados fictícios) | Linux, máquina de desenvolvimento | 200 | 1 / 0 | `1000:1000 700` / `1000:1000 600` | 4 s | OK |
| 2026-12-23 | `20261223T194255Z` (instalação de teste, dados do Auvo) | O próprio servidor | 200 | 0 / 0 | `1000:1000 700` / sem arquivos | 8 s | OK |

### 7.8 Alerta de disco e crescimento
`deploy/disk-alert.sh` (cron a cada 15 min) mede o disco onde o Docker guarda os volumes `uploads-data` e `postgres-data` (de dentro de um container que os monta somente leitura) e o disco de `BACKUP_DIR`. **Aviso em 80%, crítico em 90%** (`DISK_WARN_PERCENT`, `DISK_CRIT_PERCENT`). Alerta só quando o nível muda (e na volta ao normal), repete o crítico a cada 6 h e tenta de novo se o canal recusar. É crítico também não conseguir medir os volumes, o Docker não responder e o último backup completo ter mais de 26 h (`BACKUP_MAX_AGE_HOURS`).

- **Canal:** sempre o journald (`journalctl -t zartic360`) e, quando configurados em `deploy/ops.env`, o webhook da empresa (`ALERT_WEBHOOK_URL`, JSON com `text` e `content`) e o e-mail (`ALERT_EMAIL`, pelo `mail` do servidor). As falhas de backup e do teste de restauração usam o mesmo canal.
- **Crescimento:** uma linha por dia em `STATE_DIR/disk-usage.csv` (disco dos volumes, uploads, PostgreSQL e backups, em KiB). Atualize a tabela abaixo uma vez por mês. Arquivos acima da capacidade do servidor são gatilho para o S3 (§7.5, ADR-015).

| Mês | Uploads | PostgreSQL | Backups (14 dias) | Disco dos volumes | Observação |
|---|---|---|---|---|---|
| 2026-12 (linha de base) | 20 KiB | 48 MiB | 58 KiB | — | Ensaio local com dados fictícios; a primeira medição real vem do servidor |

### 7.9 Logs: retenção de 30 dias (RNF-14)
Em produção, todos os containers usam o driver **journald** (`deploy/compose.prod.yml`). Os logs ficam no journal do servidor, sobrevivem à recriação dos containers e saem com **30 dias** (`MaxRetentionSec=30day` em `deploy/logging/journald-zartic360.conf`, um arquivo por dia para o descarte acontecer no dia certo). `docker logs`/`deploy/compose.sh logs` continuam funcionando.

- **Consulta:** `journalctl CONTAINER_NAME=zartic360-api-1 --since "1 hour ago" -o cat`; só os avisos e erros da API: `journalctl CONTAINER_NAME=zartic360-api-1 -o cat | grep -E '"level":"(warn|error|fatal)"'`. O filtro `CONTAINER_NAME` usa o nome do container (projeto `zartic360`, padrão do `COMPOSE_PROJECT_NAME`).
- **Espaço:** `journalctl --disk-usage`. O `SystemMaxUse` (4G) é teto de segurança: se ele for atingido antes dos 30 dias, os logs mais velhos saem antes. Ajuste pelo uso observado e pelo alerta de disco.
- **Conferência:** `grep -c` de um e-mail inteiro no journal deve dar 0. Os logs só têm e-mail mascarado (`a***@dominio`), coberto pelo teste `log-secrets`.
- Por que journald e não Loki ou logrotate: retenção por idade sem serviço novo, sem perder os logs quando o container é recriado (no driver `local`/`json-file`, recriar apaga os logs) e com o mesmo `docker logs`. Exige servidor com systemd. Se um coletor central entrar (ex.: o agente de logs da nuvem), ele lê do journald.

---

## 8. Problemas comuns

| Sintoma | Causa provável | Solução |
|---|---|---|
| API encerra com `Configuração inválida: ...` | Variável ausente ou inválida | Corrija o item listado no `.env` |
| API encerra com `Rota ... sem declaração de acesso` | Rota nova sem `config.access` | Declare `can(...)`/`publicRoute()` (AGENTS.md §2.1) |
| `403 ORIGIN_NOT_ALLOWED` no front local | Front acessando a API em outra origem | Use o proxy `/api` do front; confira `PUBLIC_APP_URL` |
| `403 CSRF_INVALID` | Header `X-CSRF-Token` ausente ou divergente do cookie | Envie o valor do cookie `zartic_csrf` / `csrfToken` do login |
| Login não persiste em `http://localhost` | Cookies `Secure` em HTTP | Em dev, `COOKIE_SECURE=false` (padrão fora de produção) |
| No front, a sessão cai a cada 15 min, ou todo POST recebe `403 CSRF_INVALID` depois de recarregar a página | `COOKIE_SECURE` não combina com o protocolo da página. O front lê `__Host-zartic_csrf` em HTTPS e `zartic_csrf` em HTTP (`SPEC.md` §8.2), e a API grava um ou outro conforme o `COOKIE_SECURE` | Página em HTTP: `COOKIE_SECURE=false`. Página em HTTPS: `COOKIE_SECURE=true` |
| `INTEGRATION_VAULT_KEY: precisa ser base64 de exatamente 32 bytes` | Chave gerada com tamanho errado | `openssl rand -base64 32` |
| `ECONNREFUSED 5432` | PostgreSQL não subiu | `docker compose ps` / `docker compose logs postgres` |
| `/health/ready` → 503 `storage` | Driver `local`: pasta `STORAGE_LOCAL_ROOT` apagada, sem permissão de escrita, volume desmontado ou disco somente leitura. Driver `s3`: SeaweedFS fora do ar, bucket inexistente ou credenciais diferentes entre o `.env` da raiz e o `apps/api/.env` | `local`: confira a pasta e o dono (no container, `node`); `s3`: `docker compose --profile s3 up -d seaweedfs seaweedfs-init` e confira `S3_ACCESS_KEY_ID`/`S3_SECRET_ACCESS_KEY`/`S3_BUCKET` nos dois arquivos |
| API encerra com `STORAGE_LOCAL_ROOT: obrigatória com STORAGE_DRIVER=local` | `apps/api/.env` de antes do ADR-015 | Inclua `STORAGE_LOCAL_ROOT=./uploads` (ver `apps/api/.env.example`) |
| API encerra com `boot_failed` e `EACCES`/`EROFS` em `/data/uploads` | Pasta montada sem permissão para o usuário `node` (ex.: *bind mount* no lugar do volume nomeado) | Use o volume `uploads-data` do Compose, que herda o dono certo; com *bind mount*, `chown -R 1000:1000 <pasta> && chmod 700 <pasta>` |
| `Bind for 127.0.0.1:5432 failed: port is already allocated` | Outro projeto usa a porta | Mude `POSTGRES_PORT` (ou `REDIS_PORT`/`S3_PORT`) no `.env` da raiz e a URL correspondente no `apps/api/.env` |
| `400 VALIDATION_ERROR` com `details.reason = "empty_json_body"` | `Content-Type: application/json` enviado sem corpo | Não envie `Content-Type` em requisições sem corpo (ou envie `{}`) |
| Produção: `logging driver journald not supported` ao subir | Docker sem journald (Docker Desktop, servidor sem systemd) | No servidor, use uma distribuição com systemd (§7.9). Num ensaio local, um override com `logging: !override { driver: local }` |
| Produção: `failed to set up container networking: Address already in use` | A `EDGE_SUBNET` colide com outra rede, ou um IP automático pegou o `EDGE_PROXY_IP` | Troque `EDGE_SUBNET`, `EDGE_PROXY_IP` e `EDGE_IP_RANGE` juntos (o IP do proxy fica fora da faixa automática) |
| Produção: todo mundo recebe 429 ao mesmo tempo | A API não vê o IP do cliente: o `TRUST_PROXY` não é o IP do Caddy, ou o tráfego chega ao servidor por um NAT que troca o IP de origem | Confira `EDGE_PROXY_IP` × `docker inspect zartic360-caddy-1`; o campo `remoteAddress` do log da API deve ser o IP do cliente |
| `deploy/restore-test.sh` dá `storage: error` ou "sem arquivo no volume" | Backup incompleto ou volume extraído fora da raiz | Confira `sha256sum -c SHA256SUMS` e `tar -tzf uploads.tar.gz \| head` (as entradas começam com `uploads/`) |
