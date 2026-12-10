# DEVELOPER.md — Guia do desenvolvedor · Zartic 360°

Como preparar a máquina, rodar o projeto, configurar o ambiente e entregar mudanças. Regras de código: [`AGENTS.md`](AGENTS.md). O que construir: [`SPEC.md`](SPEC.md). Por que foi construído assim: [`docs/ADR/`](docs/ADR/).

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

Portas usadas localmente: **3333** (API), **5432** (PostgreSQL), **6379** (Redis), **8333** (S3 do SeaweedFS), **3000** (front). As portas do Compose são configuráveis no `.env` da raiz (`POSTGRES_PORT`, `REDIS_PORT`, `S3_PORT`, `API_PORT`), caso outro projeto já as use.

---

## 2. Estrutura do repositório

```
zartic360/
├─ AGENTS.md · SPEC.md · DEVELOPER.md
├─ docs/ADR/                 # decisões arquiteturais
├─ docker-compose.yml        # postgres, redis, seaweedfs (S3) (+ api opcional)
├─ docker-compose.override.yml  # só dev: publica as portas em 127.0.0.1
├─ .env.example              # variáveis do Compose (copie para .env na raiz)
├─ pnpm-workspace.yaml
└─ apps/
   ├─ web/                   # front atual (consome /api)
   └─ api/                   # backend Node.js + TypeScript
      ├─ src/                # código (ver AGENTS.md §3)
      ├─ migrations/         # SQL versionado (drizzle-kit) — nunca editar à mão após merge
      ├─ test/               # integração (PGlite) e fakes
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

# 4. Subir a infraestrutura (PostgreSQL, Redis, SeaweedFS e criação do bucket)
docker compose up -d postgres redis seaweedfs seaweedfs-init
docker compose ps -a       # serviços "healthy"; seaweedfs-init "Exited (0)"

# 5. Aplicar as migrations
pnpm --filter @zartic360/api db:migrate:dev

# 6. Criar a organização e o proprietário (imprime o link de convite para definir a senha)
pnpm --filter @zartic360/api owner:create -- --org "Zartic" --name "Seu Nome" --email voce@empresa.com.br

# 7. Rodar a API em modo watch
pnpm --filter @zartic360/api dev
```

Verificação:
- `http://localhost:3333/health/ready` → `{"status":"ok", ...}`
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
- Usuário, senha, credenciais S3, bucket e portas vêm do `.env` da **raiz** (modelo em `.env.example`: `POSTGRES_*`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_BUCKET`, `*_PORT`), com padrões de desenvolvimento. As credenciais e o bucket S3 precisam ser os mesmos do `apps/api/.env`.
- **Porta ocupada** por outro projeto: mude `POSTGRES_PORT`, `REDIS_PORT` ou `S3_PORT` no `.env` da raiz e ajuste `DATABASE_URL`, `REDIS_URL` ou `S3_ENDPOINT` no `apps/api/.env` para a mesma porta.

**S3 local (SeaweedFS, ADR-014):**
- Servidor único (`weed server -s3`) com o gateway S3 em `http://localhost:8333`, e só essa porta é publicada.
- O `seaweedfs-init` cria o bucket com versionamento e encerra. Pode ser rodado de novo sem efeito colateral.
- Acesso anônimo é negado: use as credenciais do `.env`.
- Inspecionar o bucket: `docker compose run --rm seaweedfs-init` (recria/confere) ou `aws --endpoint-url http://localhost:8333 s3 ls s3://zartic360-files --recursive` com as mesmas credenciais.

**pnpm 12:** dependências com script de instalação precisam estar em `allowBuilds` no `pnpm-workspace.yaml` (hoje `argon2` e `esbuild`). O pnpm também recusa versões publicadas há menos de 1 dia (`minimumReleaseAge`); prefira uma versão anterior a adicionar exceções.

**Front:** em outro terminal, `pnpm --filter web dev`. Em desenvolvimento, o servidor do front faz proxy de `/api` para `http://localhost:3333`, mantendo **a mesma origem**, como em produção. Não habilite CORS para contornar isso.

**API dentro do Docker** (opcional, mais próximo de produção): `docker compose up -d --build api`.

**Resetar o ambiente local** (apaga os dados locais): `docker compose down -v`, depois repita os passos 4 a 6.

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
| `S3_ENDPOINT` | não* | — | SeaweedFS local: `http://localhost:8333` (Compose: `http://seaweedfs:8333`). R2: `https://<conta>.r2.cloudflarestorage.com` |
| `S3_REGION` | não | `auto` | Região (R2 usa `auto`) |
| `S3_BUCKET` | **sim** | — | Bucket de anexos |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | **sim** | — | Credenciais do bucket |
| `S3_FORCE_PATH_STYLE` | não | `false` | `true` para o SeaweedFS |
| `RATE_LIMIT_MAX_PER_MINUTE` | não | `300` | Limite global por IP |
| `METRICS_TOKEN` | não | — | Se definido, `/metrics` exige `Authorization: Bearer <token>` |

\* Obrigatório para SeaweedFS/R2; omitido apenas para AWS S3.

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
| `test` | Vitest (unitários + integração com PGlite). Não precisa de Docker |
| `test:watch` | Vitest em modo watch |
| `db:generate` | Gera uma nova migration a partir de `src/infra/db/schema/` (`-- --name descricao_curta`) |
| `db:migrate:dev` | Aplica as migrations pendentes (dev, via `tsx`) |
| `db:migrate` | Aplica as migrations pendentes a partir do build (produção/CI) |
| `owner:create` | Cria a organização + proprietário e imprime o link de convite |
| `user:reinvite` | Reemite o link de acesso de um usuário (`-- --email <e-mail>`) e revoga os anteriores (RF-15, ADR-016). Para convidado com link vencido (inclusive o proprietário) ou usuário ativo que esqueceu a senha: o link define uma senha nova e encerra todas as sessões. Usuário suspenso precisa ser reativado antes |
| `service-account:create` | Cria uma conta de serviço com escopos e imprime a chave **uma única vez**. Mesmo caso de uso de `POST /api/admin/service-accounts`, que é o caminho normal depois da implantação |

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
pnpm --filter @zartic360/api test -- auth          # filtra por nome de arquivo
pnpm --filter @zartic360/api test -- --coverage    # cobertura (v8)
```

- **Unitários** (`src/**/*.test.ts`): fakes de repositório e portas, relógio fixo. Rodam em milissegundos.
- **Integração** (`test/integration/`): PostgreSQL em memória (PGlite) com as migrations reais + `app.inject()`. Não depende do Docker.
- Nunca use credenciais reais do Auvo em testes; o cliente Auvo recebe um `fetch` falso.

### 6.1 Teste opcional de anexos contra o R2 de homologação (B07)

Confere o armazenamento de anexos contra o Cloudflare R2 real: upload, download e remoção pela porta `ObjectStorage`. O ambiente local usa o SeaweedFS (ADR-014), e o comportamento S3 do R2 pode diferir.

- **Fora do `pnpm test` e da CI padrão.** Rode sob demanda, antes de releases que mexem em anexos, ou num job manual da CI com segredos próprios.
- **Só roda com as variáveis definidas.** Sem elas, o teste é pulado:

| Variável | Exemplo |
|---|---|
| `S3_STAGING_ENDPOINT` | `https://<conta>.r2.cloudflarestorage.com` |
| `S3_STAGING_BUCKET` | bucket **de homologação**, nunca o de produção |
| `S3_STAGING_ACCESS_KEY_ID` / `S3_STAGING_SECRET_ACCESS_KEY` | token R2 com acesso só a esse bucket |
| `S3_STAGING_REGION` | `auto` (opcional) |

```bash
# PowerShell: $env:S3_STAGING_ENDPOINT='...'; ...  (nunca grave essas credenciais em arquivo versionado)
pnpm --filter @zartic360/api test:s3-staging
```

- O teste grava só objetos fictícios sob `test/<id-aleatório>/` e os apaga ao final, mesmo em caso de falha.
- O teste e o script `test:s3-staging` são criados no B07; até lá, o comando não existe.

---

## 7. Fluxo de Git e Pull Request

### 7.1 Branches
- `main` é protegida e sempre implantável. Push direto é proibido.
- Branches curtas (até ~3 dias) a partir de `main`:

| Prefixo | Uso | Exemplo |
|---|---|---|
| `feat/` | Funcionalidade | `feat/admin-invitations` |
| `fix/` | Correção | `fix/refresh-race-409` |
| `refactor/` | Sem mudar comportamento | `refactor/customers-repository` |
| `chore/` | Build, deps, CI | `chore/bump-fastify` |
| `docs/` | Documentação, spec, ADR | `docs/adr-002-job-queue` |
| `test/` | Apenas testes | `test/isolation-customers` |

### 7.2 Commits — Conventional Commits
```
<tipo>(<escopo>): <resumo no imperativo, minúsculo, ≤ 72 caracteres>

[corpo opcional: por quê, não como]

[rodapé: Refs #123 | BREAKING CHANGE: ...]
```
Tipos: `feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `chore`, `ci`, `build`. Escopos: `api`, `web`, `auth`, `access`, `db`, `customers`, `operations`, `reports`, `processes`, `recruitment`, `infra`, `docs`.

Exemplo: `feat(auth): rotate refresh token and revoke family on reuse`

### 7.3 Pull Request
1. Atualize a branch com `main` (`git rebase origin/main`) e rode **localmente**: `typecheck`, `lint`, `test`.
2. Abra o PR com título no padrão Conventional Commits e preencha:

```markdown
## O que muda
<resumo e motivação; link para RF/RN do SPEC.md>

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
- [ ] SPEC.md / ADR atualizados quando aplicável
```

3. **CI obrigatório** (bloqueia o merge): install com lockfile congelado, `typecheck`, `lint`, `test`, `drizzle-kit check` (migrations consistentes) e build da imagem Docker.
4. **Revisão:** 1 aprovação. **2 aprovações** quando tocar em autenticação, autorização, criptografia, migrations destrutivas ou dados de produção.
5. **Merge:** *squash and merge*. A mensagem final segue Conventional Commits. A branch é apagada após o merge.
6. Código gerado por agente de IA passa pelo mesmo fluxo e pela mesma revisão humana.

### 7.4 Versões e implantação
- Tags SemVer em `main` (`api-v0.2.0`). Changelog gerado a partir dos commits.
- Implantação no servidor (sempre com `-f docker-compose.yml`, para não carregar o override de desenvolvimento): `docker compose -f docker-compose.yml --profile app pull && docker compose -f docker-compose.yml --profile app run --rm api node dist/cli/migrate.js && docker compose -f docker-compose.yml --profile app up -d api`. As migrations rodam **antes** de subir a nova versão, nunca no boot das réplicas.
- Backup do PostgreSQL antes de toda migration em produção.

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
| `/health/ready` → 503 `storage` | SeaweedFS fora do ar, bucket inexistente ou credenciais diferentes entre o `.env` da raiz e o `apps/api/.env` | `docker compose up -d seaweedfs seaweedfs-init`; confira `S3_ACCESS_KEY_ID`/`S3_SECRET_ACCESS_KEY`/`S3_BUCKET` nos dois arquivos |
| `Bind for 127.0.0.1:5432 failed: port is already allocated` | Outro projeto usa a porta | Mude `POSTGRES_PORT` (ou `REDIS_PORT`/`S3_PORT`) no `.env` da raiz e a URL correspondente no `apps/api/.env` |
| `400 VALIDATION_ERROR` com `details.reason = "empty_json_body"` | `Content-Type: application/json` enviado sem corpo | Não envie `Content-Type` em requisições sem corpo (ou envie `{}`) |
