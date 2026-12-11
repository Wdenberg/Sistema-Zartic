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

Portas usadas localmente: **3333** (API), **5432** (PostgreSQL), **6379** (Redis), **3000** (front) e, só com o S3 opcional (profile `s3`), **8333** (SeaweedFS). As portas do Compose são configuráveis no `.env` da raiz (`POSTGRES_PORT`, `REDIS_PORT`, `S3_PORT`, `API_PORT`), caso outro projeto já as use.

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
   ├─ web/                   # front atual (consome /api)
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
pnpm install --filter "@zartic360/api..."   # só a API e suas dependências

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
- Abra o link de convite impresso no passo 6, defina a senha e faça login pelo front.

**Aceitar o convite pelo `/docs` (enquanto as telas do F03 não existem):**
1. No `apps/api/.env`, inclua `CORS_ORIGINS=http://localhost:3333` e reinicie a API. A checagem de Origin (ADR-005) só aceita `PUBLIC_APP_URL` e `CORS_ORIGINS`; o Swagger roda na origem da própria API.
2. Copie o valor depois de `#token=` no link impresso pelo `owner:create`.
3. Em `/docs`, execute `POST /api/auth/invitations/accept` com `{ "token": "<valor>", "password": "<nova senha>" }`. A resposta define os cookies de sessão.
4. `GET /api/auth/me` deve responder `200` com o proprietário e todos os escopos.
5. Remova `http://localhost:3333` de `CORS_ORIGINS` quando o front assumir o fluxo.

**Docker Compose:**
- O `docker-compose.yml` é a base segura para produção (PostgreSQL, Redis e SeaweedFS sem porta publicada).
- O `docker-compose.override.yml`, carregado automaticamente em desenvolvimento, publica as portas só em `127.0.0.1`.
- Usuário, senha e portas vêm do `.env` da **raiz** (modelo em `.env.example`: `POSTGRES_*`, `*_PORT`), com padrões de desenvolvimento. As variáveis `S3_*` desse arquivo só importam com o profile `s3`, e aí precisam ser as mesmas do `apps/api/.env`.
- **Porta ocupada** por outro projeto: mude `POSTGRES_PORT`, `REDIS_PORT` ou `S3_PORT` no `.env` da raiz e ajuste `DATABASE_URL`, `REDIS_URL` ou `S3_ENDPOINT` no `apps/api/.env` para a mesma porta.

**Arquivos (disco local, ADR-015):**
- Com `STORAGE_DRIVER=local` (padrão), a API grava em `STORAGE_LOCAL_ROOT`. Em dev é `./uploads`, ou seja, `apps/api/uploads`: criada no boot e ignorada pelo Git.
- A chave do arquivo é o caminho relativo à raiz (`processes/<org>/<run>/<fileId>`), com pastas `0700` e arquivos `0600`. O tipo do arquivo não fica no disco: está em `process_files.mime`.
- API no Docker: os arquivos vão para o volume `uploads-data`, montado em `/data/uploads` e com dono `node`. Para listar: `docker compose exec api ls -lR /data/uploads`.
- Essa pasta nunca é servida por HTTP. O download é sempre pela API, com checagem de escopo.

**S3 opcional (SeaweedFS, profile `s3`, ADR-014/015)**, para exercitar o driver S3 ou ensaiar o `storage:migrate`:
- `docker compose --profile s3 up -d seaweedfs seaweedfs-init`. O `seaweedfs-init` cria o bucket com versionamento e encerra; pode ser rodado de novo sem efeito colateral.
- Para a API usar o S3: no `apps/api/.env`, `STORAGE_DRIVER=s3` e as `S3_*` (estão comentadas no modelo), com as mesmas credenciais e o mesmo bucket do `.env` da raiz. Volte para `local` ao terminar.
- Só o gateway S3 (`http://localhost:8333`) é publicado. Acesso anônimo é negado.
- Inspecionar o bucket: `aws --endpoint-url http://localhost:8333 s3 ls s3://zartic360-files --recursive`, com as mesmas credenciais.

**pnpm 12:** dependências com script de instalação precisam estar em `allowBuilds` no `pnpm-workspace.yaml` (hoje `argon2` e `esbuild`). O pnpm também recusa versões publicadas há menos de 1 dia (`minimumReleaseAge`); prefira uma versão anterior a adicionar exceções.

**Front:** em outro terminal, `pnpm --filter web dev`. Em desenvolvimento, o servidor do front faz proxy de `/api` para `http://localhost:3333`, mantendo **a mesma origem**, como em produção. Não habilite CORS para contornar isso.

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
| `METRICS_TOKEN` | não | — | Se definido, `/metrics` exige `Authorization: Bearer <token>` |

\* Com `s3`: obrigatório para SeaweedFS/R2, omitido apenas para AWS S3. Com `local`, todas as `S3_*` são ignoradas (e o `storage:migrate` as lê para o destino).

**Segredos em produção:** ficam fora do repositório e da imagem Docker, em arquivo `.env` com permissão `600` no servidor ou num gerenciador de segredos quando migrar para a nuvem.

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
- [ ] typecheck · lint · test verdes
- [ ] config.access com menor escopo suficiente; consultas filtram organization_id
- [ ] Auditoria das ações sensíveis; nenhum segredo em log/resposta
- [ ] Especificação (docs/spec/ ou SPEC.md) e ADR atualizados quando aplicável; fragmento em docs/changelog/unreleased/
- [ ] Área sensível (item 4)? Relatório da revisão independente anexado ao PR
```

3. **CI obrigatório** (bloqueia o merge): install com lockfile congelado, `typecheck`, `lint`, `test`, `drizzle-kit check` (migrations consistentes) e build da imagem Docker. Pipeline: `.github/workflows/ci.yml` (jobs `api` e `image`). Roda em todo PR e nos pushes para a `main` e a `Developer`; na proteção das duas, marque os dois jobs como obrigatórios.
4. **Revisão:** todo PR precisa de 1 aprovação humana. Se tocar em **área sensível** (autenticação, autorização, criptografia, migrations destrutivas ou dados de produção), precisa também de uma **revisão independente** feita por uma sessão nova do agente de IA, com o relatório anexado ao PR **antes** da aprovação humana.
   - **Sessão nova:** sem o histórico da sessão que escreveu o código. Ela recebe só o diff do PR (`git diff origin/Developer...HEAD`; no hotfix, `origin/main`), o `AGENTS.md`, o `SPEC.md`, os arquivos de `docs/spec/` dos módulos tocados e os ADRs que o diff toca.
   - **O que ela confere:** defeitos de correção e de segurança, com atenção à área sensível tocada, e o checklist do `AGENTS.md` §6 item a item.
   - **Relatório:** comentário no PR com o commit revisado, cada achado com arquivo, linha e gravidade, e o que ficou fora da revisão. Sem achados, o relatório diz isso.
   - **Achados:** cada um é corrigido num commit novo ou justificado em resposta ao comentário. Se a correção mexer na área sensível, uma nova sessão revisa de novo o último commit.
   - **Aprovação humana:** vem depois do relatório e confere que cada achado foi corrigido ou justificado.
   - **Mantenedor único:** o GitHub não aceita a aprovação de quem abriu o PR. Por isso a proteção da `Developer` e da `main` exige a CI (item 3), mas não um número de aprovações. A aprovação humana é uma revisão do mantenedor no PR, do tipo *Comment*, que diz "Aprovado" e o commit aprovado. O merge só acontece depois dela. Se entrar uma segunda pessoa no projeto, volta a valer a aprovação pelo GitHub, e a revisão independente continua obrigatória nas áreas sensíveis.
5. **Merge:**
   - branch de trabalho → `Developer`: *squash and merge*. A mensagem final segue Conventional Commits. A branch é apagada após o merge;
   - `Developer` → `main` (release) e `main` → `Developer` (depois de hotfix): *merge commit*, nunca squash. Com squash, as duas branches divergem e cada release volta a dar conflito.
6. Código gerado por agente de IA passa pelo mesmo fluxo e pela mesma revisão humana. A revisão independente do item 4 complementa a aprovação humana, nunca a substitui, e a sessão que escreveu o código não revisa o próprio PR.

### 7.4 Versões e implantação
- Tags SemVer em `main` (`api-v0.2.0`). Changelog gerado a partir dos commits.
- **Versão do `SPEC.md`** (`AGENTS.md` §2.4): a branch de trabalho não toca no número nem no changelog do `SPEC.md`.
  - **Fragmento:** a branch que muda a especificação descreve a mudança em `docs/changelog/unreleased/<branch>.md`, com o nome da branch trocando `/` por `-` (`feat/processes` → `feat-processes.md`). O arquivo tem só itens de lista, no estilo do changelog. Cada branch tem o seu arquivo, então duas branches nunca editam o mesmo trecho.
  - **Release** (PR `Developer` → `main`): o último commit na `Developer` junta os fragmentos numa versão nova no changelog do `SPEC.md`, atualiza a linha "Versão da spec" e apaga os fragmentos. Minor quando algum fragmento muda requisito, regra, modelo ou contrato; patch para correção de texto. Os itens seguem a ordem em que as branches entraram na `Developer`, que este comando lista: `git log --first-parent --diff-merges=first-parent --diff-filter=A --reverse --format=%h --name-only origin/main..origin/Developer -- docs/changelog/unreleased/`. Uma release pode reunir várias branches numa versão só.
  - **Hotfix:** quem faz o merge transforma o fragmento do hotfix na versão nova, no último commit do PR, já atualizado com a `main`.
  - Assim duas branches nunca disputam o mesmo número.
- Implantação no servidor (sempre com `-f docker-compose.yml`, para não carregar o override de desenvolvimento): `docker compose -f docker-compose.yml --profile app pull && docker compose -f docker-compose.yml --profile app run --rm api node dist/cli/migrate.js && docker compose -f docker-compose.yml --profile app up -d api`. As migrations rodam **antes** de subir a nova versão, nunca no boot das réplicas.
- Backup do PostgreSQL antes de toda migration em produção.

### 7.5 Migrar os arquivos para S3 (nuvem, ADR-015)
Gatilhos: mais de uma réplica da API, migração para a nuvem ou arquivos acima da capacidade do servidor. As chaves não mudam, então o banco não muda.
1. Inclua as `S3_*` do destino no `.env` da API, sem mudar o `STORAGE_DRIVER`: com `local`, elas são ignoradas pela API.
2. Simule: `docker compose -f docker-compose.yml --profile app run --rm api node dist/cli/storage-migrate.js --from local --to s3 --dry-run`.
3. Copie, com a API no ar, rodando o mesmo comando sem `--dry-run`. Repetir é seguro, porque o que já está idêntico é pulado.
4. Numa janela curta sem uploads (`stop api`), rode de novo e confirme `Divergências: 0`.
5. Troque para `STORAGE_DRIVER=s3`, suba a API (`up -d api`) e confira `/health/ready`.
6. Guarde o volume `uploads-data` até um ciclo de backup validado no S3; só então remova-o.

### 7.6 Migrar os dados da versão Sites (D1 → PostgreSQL, B10)
Regras no SPEC §11. O banco de destino já tem as migrations aplicadas, e o `.env` da API tem a mesma `INTEGRATION_VAULT_KEY` da versão Sites (sem ela, a credencial do Auvo é rejeitada e precisa ser configurada de novo) e o `AUVO_TIMEZONE` das datas antigas (ex.: `America/Fortaleza`).
1. Congele a versão Sites (somente leitura) e exporte o D1: `npx wrangler d1 export <banco> --remote --output d1.sql`. O arquivo tem dados pessoais e a credencial cifrada: guarde-o fora do repositório e apague-o depois do aceite.
2. Escreva a lista das seleções do recrutamento abertas no corte (D6), um id antigo por linha, em `ativas.txt`.
3. Simule: `pnpm --filter @zartic360/api import:d1 -- --file d1.sql --org-name "<nome>" --active-selections ativas.txt --dry-run` (no servidor, o mesmo comando do passo 4 com `--dry-run`). Nada é gravado. Corrija o que o relatório apontar (rejeitados, seleções sem decisão) ou registre o aceite de cada item.
4. Faça backup do PostgreSQL e rode sem `--dry-run`, com `--out-dir <pasta fora do repositório>`. No servidor, pela imagem da API, com uma pasta montada que o usuário `node` do contêiner consiga gravar: `docker compose -f docker-compose.yml --profile app run --rm -v "$PWD/migracao:/migracao" api node dist/cli/import-d1.js --file /migracao/d1.sql --org-name "<nome>" --active-selections /migracao/ativas.txt --out-dir /migracao/saida`.
5. Confira o relatório (código de saída 0 = sem divergência). Rodar de novo é seguro: não duplica nada nem gera convite novo.
6. Envie a cada pessoa o próprio link do `convites.csv`, por canal seguro, e apague o arquivo. Link vencido: `user:reinvite`. Membros suspensos no D1 ficam convidados sem link; decida pela Administração se reenvia ou cancela o convite.
7. Passe o `selecoes-renomeadas.csv` ao operador do robô de recrutamento: ele usa os ids novos nas seleções ativas renomeadas.
8. Copie os anexos do R2 com as mesmas chaves: aponte as `S3_*` para o bucket da versão Sites e rode `storage:migrate -- --from s3 --to local` (ou `--to s3` para outro bucket), como no §7.5. As chaves ficam iguais, então o banco não muda.
9. Compare um relatório mensal lado a lado com a versão Sites antes do aceite.

---

## 8. Problemas comuns

| Sintoma | Causa provável | Solução |
|---|---|---|
| API encerra com `Configuração inválida: ...` | Variável ausente ou inválida | Corrija o item listado no `.env` |
| API encerra com `Rota ... sem declaração de acesso` | Rota nova sem `config.access` | Declare `can(...)`/`publicRoute()` (AGENTS.md §2.1) |
| `403 ORIGIN_NOT_ALLOWED` no front local | Front acessando a API em outra origem | Use o proxy `/api` do front; confira `PUBLIC_APP_URL` |
| `403 CSRF_INVALID` | Header `X-CSRF-Token` ausente ou divergente do cookie | Envie o valor do cookie `zartic_csrf` / `csrfToken` do login |
| Login não persiste em `http://localhost` | Cookies `Secure` em HTTP | Em dev, `COOKIE_SECURE=false` (padrão fora de produção) |
| `INTEGRATION_VAULT_KEY: precisa ser base64 de exatamente 32 bytes` | Chave gerada com tamanho errado | `openssl rand -base64 32` |
| `ECONNREFUSED 5432` | PostgreSQL não subiu | `docker compose ps` / `docker compose logs postgres` |
| `/health/ready` → 503 `storage` | Driver `local`: pasta `STORAGE_LOCAL_ROOT` apagada, sem permissão de escrita, volume desmontado ou disco somente leitura. Driver `s3`: SeaweedFS fora do ar, bucket inexistente ou credenciais diferentes entre o `.env` da raiz e o `apps/api/.env` | `local`: confira a pasta e o dono (no container, `node`); `s3`: `docker compose --profile s3 up -d seaweedfs seaweedfs-init` e confira `S3_ACCESS_KEY_ID`/`S3_SECRET_ACCESS_KEY`/`S3_BUCKET` nos dois arquivos |
| API encerra com `STORAGE_LOCAL_ROOT: obrigatória com STORAGE_DRIVER=local` | `apps/api/.env` de antes do ADR-015 | Inclua `STORAGE_LOCAL_ROOT=./uploads` (ver `apps/api/.env.example`) |
| API encerra com `boot_failed` e `EACCES`/`EROFS` em `/data/uploads` | Pasta montada sem permissão para o usuário `node` (ex.: *bind mount* no lugar do volume nomeado) | Use o volume `uploads-data` do Compose, que herda o dono certo; com *bind mount*, `chown -R 1000:1000 <pasta> && chmod 700 <pasta>` |
| `Bind for 127.0.0.1:5432 failed: port is already allocated` | Outro projeto usa a porta | Mude `POSTGRES_PORT` (ou `REDIS_PORT`/`S3_PORT`) no `.env` da raiz e a URL correspondente no `apps/api/.env` |
| `400 VALIDATION_ERROR` com `details.reason = "empty_json_body"` | `Content-Type: application/json` enviado sem corpo | Não envie `Content-Type` em requisições sem corpo (ou envie `{}`) |
