# Zartic 360°

Sistema interno de gestão da Zartic para centralizar clientes, atendimentos do Auvo/AuvoDesk, revisões técnicas, relatórios mensais, processos internos e recrutamento.

Este repositório é um monorepo pnpm com uma API própria e o front em migração, módulo a módulo, do JavaScript legado para uma SPA Vite + React + TypeScript ([ADR-013](docs/ADR/013-estrategia-frontend.md)).

> Documento funcional: [SPEC.md](SPEC.md) e [docs/spec/](docs/spec/), um arquivo por módulo  
> Guia de desenvolvimento e implantação: [DEVELOPER.md](DEVELOPER.md)  
> Regras para agentes e contribuidores: [AGENTS.md](AGENTS.md)  
> Decisões arquiteturais: [docs/ADR/README.md](docs/ADR/README.md)

## Estado atual

O backend já implementa os fluxos de fundação, identidade, administração, clientes, integração Auvo, sincronização de atendimentos, relatórios, processos, recrutamento, artigos e visão geral. Não há dados antigos a migrar. A situação de cada tarefa fica em [docs/TAREFAS-RESTANTES.md](docs/TAREFAS-RESTANTES.md).

| Área | Estado |
|---|---|
| Autenticação, convite, sessão e troca de senha | Implementada |
| Usuários, permissões, auditoria e contas de serviço | Implementada |
| Clientes, importação CSV/Auvo e prévia Auvo | Implementada |
| Configuração Auvo e sincronização de tarefas/chamados | Implementada |
| Atendimentos, revisões técnicas e notas de relatório | Implementada |
| Relatório técnico e exportação CSV | Implementada |
| Processos, anexos e catálogo | Implementada |
| Recrutamento e importação por conta de serviço | Implementada |
| Artigos 360 e visão geral | Implementada |
| Migração dos dados do D1 | Não se aplica: a versão antiga nunca foi usada |

O Auvo/AuvoDesk é usado somente para leitura. O sistema não envia dados ou altera registros no Auvo; a única operação externa não GET é o login `/v2/login`.

## Estrutura

```text
zartic360/
├── apps/
│   ├── api/                 # Fastify + TypeScript + PostgreSQL + Redis
│   │   ├── src/             # Código da API por módulos
│   │   ├── migrations/      # Migrations Drizzle versionadas
│   │   ├── test/            # Integração, contratos e fixtures
│   │   ├── uploads/         # Arquivos locais em desenvolvimento
│   │   └── Dockerfile
│   └── web/                 # Front: Vite + React + TypeScript, com o legado em public/legacy/
│       ├── src/             # Código novo (React), estilos e rotas do app
│       ├── public/          # Scripts legados, questionários e favicon (copiados sem build)
│       └── tests/           # Testes dos scripts legados e das rotas do proxy
├── docs/
│   ├── ADR/                 # Decisões arquiteturais
│   ├── prompts/             # Planos de implementação por tarefa
│   └── TAREFAS-RESTANTES.md
├── docker-compose.yml
├── .env.example
└── pnpm-workspace.yaml
```

## Tecnologias

- **Backend:** Node.js 22, Fastify 5, TypeScript, Zod e OpenAPI/Swagger.
- **Dados:** PostgreSQL 16, Drizzle ORM e migrations SQL.
- **Cache:** Redis em produção; memória em desenvolvimento/testes.
- **Segurança:** cookies HttpOnly, CSRF, RBAC por escopos, argon2id e AES-256-GCM.
- **Arquivos:** disco local por padrão, com porta `ObjectStorage` preparada para S3 compatível.
- **Front:** Vite 8, React 19 e TypeScript, servido como arquivos estáticos pelo proxy; o JavaScript legado sai módulo a módulo.
- **Testes:** Vitest, PGlite e contratos de armazenamento.

## Pré-requisitos

- Node.js 22.13 ou superior
- pnpm 12.25.1
- Docker Engine + Compose v2
- Git
- OpenSSL

Confira as versões:

```bash
node -v
pnpm -v
docker compose version
```

## Executar localmente

### 1. Instalar dependências

Na raiz do repositório:

```bash
pnpm install
```

### 2. Criar os arquivos de ambiente

```bash
cp .env.example .env
cp apps/api/.env.example apps/api/.env
```

Gere os segredos da API:

```bash
openssl rand -base64 48
openssl rand -base64 32
```

Preencha `JWT_SECRET` e `INTEGRATION_VAULT_KEY` em `apps/api/.env`. O segundo valor deve conter exatamente 32 bytes quando decodificado.

Os padrões locais usam:

- PostgreSQL em `localhost:5432`
- Redis em `localhost:6379`
- API em `localhost:3333`
- Front em `localhost:3000`

### 3. Subir infraestrutura

```bash
docker compose up -d postgres redis
docker compose ps
```

Para usar o armazenamento S3 compatível opcional:

```bash
docker compose --profile s3 up -d seaweedfs seaweedfs-init
```

### 4. Aplicar migrations

```bash
pnpm --filter @zartic360/api db:migrate:dev
```

### 5. Criar a organização e o proprietário

```bash
pnpm --filter @zartic360/api owner:create -- --org "Zartic" --name "Seu Nome" --email voce@empresa.com.br
```

O comando imprime o link de convite para definir a senha inicial.

### 6. Iniciar a API

```bash
pnpm --filter @zartic360/api dev
```

Endpoints locais:

- API: `http://localhost:3333`
- Swagger UI: `http://localhost:3333/docs`
- OpenAPI JSON: `http://localhost:3333/docs/json`
- Health live: `http://localhost:3333/health/live`
- Health ready: `http://localhost:3333/health/ready`
- Métricas: `http://localhost:3333/metrics`

### 7. Iniciar o front

Em outro terminal:

```bash
pnpm --filter web dev
```

O front fica em `http://localhost:3000` e encaminha `/api` e `/health` para a API em `localhost:3333`, mantendo a mesma origem em desenvolvimento e em produção. `pnpm --filter web build` gera os arquivos estáticos em `apps/web/dist`; os demais scripts estão no [DEVELOPER.md](DEVELOPER.md) §3.

## API Docker

Para subir a API também no Compose:

```bash
docker compose up -d --build api
```

Com a API no Compose, o banco usa a rede interna do Docker, os arquivos ficam no volume `uploads-data` em `/data/uploads` e a porta publicada pode ser configurada por `API_PORT` no `.env` da raiz.

Em produção:

```bash
docker compose -f docker-compose.yml --profile app up -d
```

Não carregue `docker-compose.override.yml` em produção. Os padrões seguros mantêm PostgreSQL, Redis e SeaweedFS fora da rede do host.

## Configuração

As variáveis são validadas na inicialização. Confira o modelo completo em:

- [`.env.example`](.env.example): PostgreSQL, Redis opcional, portas e S3 local do Compose.
- [`apps/api/.env.example`](apps/api/.env.example): ambiente da API, cookies, JWT, cofre Auvo, storage e rate limit.
- [`DEVELOPER.md`](DEVELOPER.md): tabela detalhada das variáveis e procedimentos de implantação.

Variáveis obrigatórias fora de ambiente de teste:

- `PUBLIC_APP_URL`
- `DATABASE_URL`
- `JWT_SECRET`
- `INTEGRATION_VAULT_KEY`
- `STORAGE_LOCAL_ROOT` quando `STORAGE_DRIVER=local`
- `REDIS_URL` em produção

Em produção, `COOKIE_SECURE` não pode ser desabilitado e `TRUST_PROXY` deve refletir o proxy reverso real.

## Scripts principais

Na raiz:

```bash
pnpm typecheck
pnpm lint
pnpm test
```

Comandos da API:

| Comando | Uso |
|---|---|
| `pnpm --filter @zartic360/api dev` | API em modo watch |
| `pnpm --filter @zartic360/api build` | Build para `dist/` |
| `pnpm --filter @zartic360/api start` | Executar o build |
| `pnpm --filter @zartic360/api typecheck` | Verificação TypeScript |
| `pnpm --filter @zartic360/api lint` | ESLint e limites entre camadas |
| `pnpm --filter @zartic360/api test` | Todos os testes Vitest |
| `pnpm --filter @zartic360/api db:generate -- --name descricao` | Gerar migration |
| `pnpm --filter @zartic360/api db:migrate:dev` | Aplicar migrations em desenvolvimento |
| `pnpm --filter @zartic360/api db:check` | Conferir consistência das migrations |
| `pnpm --filter @zartic360/api owner:create -- --org "Zartic" --name "Nome" --email email@empresa.com.br` | Criar organização e proprietário |
| `pnpm --filter @zartic360/api user:reinvite -- --email email@empresa.com.br` | Reemitir link de acesso |
| `pnpm --filter @zartic360/api service-account:create -- --org-id <uuid> --name "Integração" --scopes recruitment:import` | Criar conta de serviço |
| `pnpm --filter @zartic360/api storage:migrate -- --from local --to s3 --dry-run` | Pré-visualizar migração de arquivos |

## Testes

Os testes unitários ficam ao lado do código em `apps/api/src/**/*.test.ts`. A integração usa PGlite, aplica migrations reais e valida os módulos pela aplicação Fastify, sem chamar o Auvo.

```bash
pnpm --filter @zartic360/api test
pnpm --filter @zartic360/api test auth
pnpm --filter @zartic360/api test --coverage
pnpm --filter @zartic360/api test -- --project integration
```

As credenciais reais do Auvo nunca devem ser usadas nos testes. Integrações externas recebem um `fetch` falso ou uma porta injetável.

## Banco e arquivos

- Todo schema é alterado por migration gerada e revisada.
- Não edite uma migration já mergeada; crie uma migration seguinte.
- Consultas e alterações são isoladas por `organization_id`.
- Escritas com mais de uma tabela usam transação unitária, incluindo auditoria.
- O disco local não é servido diretamente por HTTP; downloads passam pela API com controle de escopo.
- Banco e arquivos devem entrar no mesmo ciclo de backup e restauração.

Consulte [ADR-002](docs/ADR/002-postgresql-drizzle-migrations.md), [ADR-015](docs/ADR/015-armazenamento-disco-local.md) e [ADR-006](docs/ADR/006-rbac-escopos-fail-closed.md) para o modelo técnico.

## CI e fluxo de entrega

O workflow [.github/workflows/ci.yml](.github/workflows/ci.yml) executa:

1. instalação com lockfile congelado
2. typecheck da API
3. lint da API
4. testes
5. validação de migrations
6. build da imagem Docker

A política do repositório exige branches a partir da `Developer` e entrega na `Developer` por PR. A `main` recebe apenas a `Developer` ou hotfixes, conforme [DEVELOPER.md](DEVELOPER.md).

## Documentação de referência

- [SPEC.md](SPEC.md): o que vale para todos os módulos e o índice deles.
- [docs/spec/](docs/spec/): requisitos, regras de negócio e contratos de cada módulo.
- [AGENTS.md](AGENTS.md): padrões obrigatórios de arquitetura, segurança e testes.
- [DEVELOPER.md](DEVELOPER.md): setup, scripts, variáveis e implantação.
- [docs/ADR/](docs/ADR/): decisões arquiteturais.
- [docs/prompts/](docs/prompts/): tarefas e sequenciamento do backend/front.
- [docs/TAREFAS-RESTANTES.md](docs/TAREFAS-RESTANTES.md): situação atual e pendências conhecidas.