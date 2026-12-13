# AGENTS.md — Diretrizes para agentes de IA

Este arquivo é **normativo**. Todo agente de IA (e todo humano) que altera este repositório segue estas regras. Em caso de conflito, a ordem de precedência é:

1. Instruções explícitas do mantenedor na tarefa atual
2. Este `AGENTS.md`
3. `SPEC.md` e os arquivos de módulo em `docs/spec/` (o que construir)
4. ADRs aceitos em `docs/ADR/` (por que foi construído assim)
5. `DEVELOPER.md` (como rodar)

Se uma tarefa exigir violar uma regra deste arquivo, **pare e pergunte**. Não contorne.

---

## 1. Contexto em 30 segundos

- **Produto:** Zartic 360°, sistema interno de gestão (clientes, atendimentos Auvo, relatórios técnicos mensais, processos internos, recrutamento, administração de usuários).
- **Repositório:** monorepo pnpm.
  - `apps/web`: front atual (JavaScript puro em `public/`, servido pelo Next/vinext). Consome a API.
  - `apps/api`: **backend Node.js + TypeScript** (Fastify, Zod, PostgreSQL, Redis, arquivos em disco local ou S3). Alvo principal deste documento.
- **Implantação:** front e API no **mesmo domínio**, atrás de um proxy reverso com TLS, no servidor da empresa (nuvem no futuro). A API responde em `/api/*`.
- **Fonte da verdade funcional:** `SPEC.md` (o que vale para todos os módulos e o índice deles) e `docs/spec/<módulo>.md` (um arquivo por módulo). **Decisões de arquitetura:** `docs/ADR/`.

---

## 2. Regras invioláveis (MUST / MUST NOT)

### 2.1 Segurança
- **MUST** declarar `config.access` em **toda** rota. Rota sem declaração derruba o boot, e isso é intencional. Use `can(...)`, `canAny(...)`, `authenticated()` ou `publicRoute()`.
- **MUST** checar escopo em toda operação de negócio. O guard checa na borda, e o serviço checa de novo quando a regra depende do registro (ex.: Processos de DP).
- **MUST** filtrar **toda** consulta por `organization_id` do principal. Nunca confie em `organizationId` vindo do cliente.
- **MUST NOT** retornar, logar ou auditar segredos: senhas, hashes, tokens, cookies, `apiKey`/`apiToken` do Auvo, `sealed`. O logger e a auditoria fazem redação, mas não dependa só deles.
- **MUST NOT** colocar dados pessoais ou segredos em URL/query string.
- **MUST NOT** desabilitar ou afrouxar CSRF, checagem de Origin, CORS, `HttpOnly`/`Secure`/`SameSite`, rate limit ou o hook fail-closed de rotas.
- **MUST** usar argon2id (`infra/crypto/password.ts`) para senhas. **MUST NOT** usar SHA/MD5/bcrypt para senha. SHA-256 é aceito **apenas** para tokens aleatórios de alta entropia.
- **MUST NOT** escrever no Auvo. A integração é somente leitura; o único POST externo permitido é `/v2/login`.
- Contas de serviço só acessam rotas que declaram `principals: ['service']` explicitamente.

### 2.2 Dados e banco
- **MUST** alterar o schema somente via migration gerada (`pnpm --filter @zartic360/api db:generate`) e revisada no PR. **MUST NOT** editar uma migration já mergeada; crie outra.
- **MUST** seguir as convenções de nomes (§4.3).
- **MUST** gravar a auditoria **na mesma transação** da alteração auditada.
- **MUST** usar `revision` (concorrência otimista) em entidades editadas por mais de uma pessoa, e responder `409 REVISION_CONFLICT` quando ela divergir.
- **MUST NOT** usar SQL montado por concatenação. Use o Drizzle ou `sql\`...\`` com parâmetros.

### 2.3 Contratos
- **MUST** validar com Zod: env, body, params, query **e respostas**. Toda rota tem `schema` completo.
- **MUST** manter o envelope de erro único `{ error: { code, message, details?, requestId } }` com os códigos de `shared/errors.ts`. Mensagens ao usuário em **PT-BR**, sem detalhe técnico.
- **MUST NOT** quebrar contrato público sem versionar ou combinar a migração com o front no mesmo PR.

### 2.4 Processo
- **MUST** escrever ou atualizar testes no mesmo PR da mudança de comportamento.
- **MUST** atualizar a especificação quando mudar requisito, regra de negócio, modelo ou contrato: o arquivo do módulo em `docs/spec/` ou, no que vale para todos os módulos, o `SPEC.md`. ID novo (RF/RN) sai da faixa do módulo no índice do `SPEC.md`. **MUST** criar um ADR quando mudar uma decisão arquitetural.
- **MUST NOT** editar o texto de um ADR aceito. Nele só mudam três coisas:
  - o campo **Status**, para apontar a errata ou o ADR que o substitui;
  - a seção **Errata**, no fim do arquivo;
  - os marcadores *→ ver Errata En*, cada um numa linha própria logo depois do trecho corrigido.
  - **Correção de texto** vai na Errata, com data, origem, o trecho como foi aceito ("Onde se lê"), a correção ("Leia-se") e o motivo de não ser mudança de decisão. Conta como correção de texto: omissão, ambiguidade, erro de fato ou detalhe que o próprio ADR deixou para uma tarefa.
  - **Mudança de decisão** vai num ADR novo, que cita o anterior. O anterior fica "Substituído" no todo ou na parte, no status e no índice de `docs/ADR/README.md`.
  - Na dúvida entre os dois, **pare e pergunte** (§7). O procedimento está em `docs/ADR/README.md`.
- **MUST** criar branches de trabalho a partir da `Developer` e entregá-las nela por PR. A `main` só recebe a `Developer` (release) ou um hotfix (`DEVELOPER.md` §7.1).
- **MUST NOT** alterar o número de versão nem o changelog do `SPEC.md` numa branch. A branch que muda a especificação descreve a mudança num fragmento, `docs/changelog/unreleased/<branch>.md` (o nome da branch com `/` trocada por `-`). A release `Developer` → `main` junta os fragmentos na próxima versão e define o número (`DEVELOPER.md` §7.4).
- **MUST NOT** adicionar dependência sem justificar no PR (o que resolve, alternativa nativa, licença, manutenção).
- **MUST NOT** commitar `.env`, credenciais, dumps de banco ou dados reais de clientes. Testes usam dados fictícios (`*.invalid`, nomes genéricos).

---

## 3. Arquitetura (resumo operacional)

```
apps/api/src/
├─ main.ts              # bootstrap: loadEnv() → createApp() → listen; shutdown gracioso
├─ app.ts               # createApp(deps) — monta o núcleo (plugins, guard, health, métricas) e registra os módulos de modules/index.ts; usado também nos testes
├─ config/env.ts        # schema Zod do ambiente (fail-fast)
├─ shared/              # AppError/Errors, envelope de erro, helpers Zod, paginação
├─ infra/               # adaptadores técnicos — NÃO contêm regra de negócio
│  ├─ db/               # client, schema/, pg-errors (SQLSTATE → AppError), migrate
│  ├─ cache/            # porta Cache (Redis | Memória), CacheKeys/CacheTtl
│  ├─ crypto/           # password (argon2id), tokens (JWT/opaque/sha256), vault (AES-GCM)
│  ├─ http/             # cookies, csrf, plugins (helmet, cors, rate-limit, swagger, error handler)
│  ├─ observability/    # request-context (correlation id), logger, metrics, health
│  └─ storage/          # porta ObjectStorage: disco local por padrão, S3 para a nuvem (STORAGE_DRIVER — ADR-015)
└─ modules/
   ├─ index.ts          # lista dos módulos, um por linha, em ordem alfabética (ADR-017)
   ├─ module.ts         # contrato AppModule, contexto (ctx) e registerModules
   └─ <módulo>/         # um diretório por contexto de negócio
      ├─ <m>.module.ts     # monta o módulo: repository e service com o ctx; registra as rotas com o prefixo
      ├─ <m>.routes.ts     # HTTP: schema Zod + config.access; chama o service; nada de SQL
      ├─ <m>.schemas.ts    # schemas Zod de entrada/saída (com .meta({ id }) para o OpenAPI)
      ├─ <m>.service.ts    # casos de uso e regras de negócio; recebe dependências por construtor
      ├─ <m>.repository.ts # interface + implementação Drizzle; único lugar com acesso ao banco
      └─ <m>.test.ts       # testes unitários do service com fakes
```

**Regras de dependência (direção única):**

`routes → service → repository/ports → infra`

- `routes` não importa `infra/db`.
- `service` não importa Fastify (`FastifyRequest`, `reply`) e não conhece HTTP. Recebe o `Principal` e DTOs validados.
- `infra` não importa `modules` (exceção: tipos).
- Módulos não importam o `repository` de outro módulo; use o `service` público do outro módulo.
- `<m>.module.ts` é o único arquivo que monta o módulo: cria repository e service com o que vem no `ctx` e registra as próprias rotas. Só `src/modules/index.ts` o importa, e o `app.ts` não registra rotas de módulo (ADR-017; o ESLint confere).
- Serviço que um módulo usa de outro: o dono publica com `ctx.provide()` e quem usa lê com `ctx.service()` (nomes e tipos em `ModuleServices`). Quem usa vem depois na lista; senão, a API não sobe.
- Dependências externas (Auvo, S3, relógio, cache, e-mail) entram por **porta/interface** injetada, nunca por import direto no service.

**Unidade de trabalho:** operações que escrevem em mais de uma tabela (incluindo a auditoria) usam `uow.run(async ({ repo, audit }) => ...)`, que abre uma transação.

---

## 4. Padrões de código

### 4.1 TypeScript
- `strict`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`. ESM com extensão `.js` nos imports relativos.
- Proibido `any` explícito. Exceção: tipos de terceiros, com comentário `// motivo:`.
- Prefira `type`/`interface` explícitos em fronteiras públicas (service, repository, ports).
- Datas: `Date` no domínio, `timestamptz` no banco, ISO-8601 UTC na API. Datas sem hora (`YYYY-MM-DD`) ficam como string validada.
- O relógio entra como dependência (`clock: () => Date`), nunca `new Date()` direto no service. Isso garante testes determinísticos.

### 4.2 Rotas (modelo obrigatório)
```ts
app.patch('/:id', {
  config: { access: can('admin:edit') },
  schema: {
    tags: ['Administração'],
    summary: 'Atualizar usuário',
    params: z.object({ id: z.uuid() }),
    body: updateUserBodySchema,
    response: { 200: userSchema, 404: errorResponseSchema, 409: errorResponseSchema, ...stdErrors },
  },
}, async (request) => usersService.update(requireUser(request), request.params.id, request.body));
```

### 4.3 Banco: convenções
| Item | Regra | Exemplo |
|---|---|---|
| Tabela | snake_case, plural | `refresh_tokens` |
| Coluna | snake_case (escreva camelCase no Drizzle; `casing: 'snake_case'`) | `organization_id` |
| PK | `id uuid default gen_random_uuid()` | `pk_users` |
| FK | `fk_<tabela>__<coluna>` (composta: `fk_<tabela>__<col1>_<col2>`) | `fk_users__organization_id`, `fk_operations__organization_id_customer_id` |
| Único | `uq_<tabela>__<colunas>` | `uq_users__email` |
| Índice | `ix_<tabela>__<colunas>` | `ix_operations__organization_id_source_period` |
| Check | `ck_<tabela>__<regra>` | `ck_users__status` |
| Datas | `timestamptz`; `created_at`/`updated_at` em toda tabela mutável | — |
| JSON | `jsonb` somente para dados semiestruturados; o que é filtrado vira coluna | `operations.payload` |
| Enum | `varchar` + `CHECK` (evita `ALTER TYPE` em migration) | `ck_users__status` |

- Toda FK nova precisa de índice que comece pela coluna da FK (se a PK já não cobrir).
- **FK de tabela filha multi-tenant é composta com `organization_id`:**
  - Quando filho e pai têm `organization_id`, a FK é `(organization_id, <coluna>) → pai(organization_id, id)`. O pai declara `uq_<pai>__organization_id_id`. Assim o banco garante que o pai é da mesma organização.
  - FK opcional com `ON DELETE SET NULL` anula **só a coluna da FK**: `ON DELETE SET NULL ("<coluna>")` (PostgreSQL 15+). O Drizzle não gera essa lista de colunas, então ajuste o SQL da migration gerada.
  - Dê uma mensagem de negócio à constraint em `constraintMessages`, tratando o pai de outra organização como inexistente.
  - O teste `schema-constraints` falha se alguma FK entre tabelas com `organization_id` não incluir essa coluna.
- Erros do PostgreSQL passam por `mapPgError`. Para constraints com mensagem de negócio, adicione a entrada em `constraintMessages`.

### 4.4 Erros
- Lance `Errors.*` (ou `new AppError(code, status, mensagem)`). Nunca `throw new Error('...')` para erro de negócio.
- Erros inesperados viram `500 INTERNAL_ERROR`, com log completo no servidor e mensagem genérica ao cliente.

### 4.5 Logs, auditoria e métricas
- Log estruturado (pino) via `request.log`/logger injetado. **Proibido** `console.log`.
- Mensagens de log em `snake_case` curto (`auvo_sync_failed`) e contexto em objeto (`{ resource, period }`).
- Ações sensíveis → `audit.record(...)` com `action` no formato `<entidade>.<verbo_passado>` (`user.invited`, `auth.login_failed`, `auvo.credentials_configured`). Lista mínima na seção Auditoria do arquivo de cada módulo em `docs/spec/` (regras gerais no `SPEC.md` §6).
- Nova operação externa (Auvo, S3) → métrica de duração e erro.

### 4.6 Cache
- Somente via porta `Cache` e chaves de `CacheKeys` com TTL de `CacheTtl`.
- Todo `set` precisa de uma estratégia de invalidação documentada **no mesmo PR**: quem escreve o dado chama `cache.del(...)` após o commit da transação.
- Falha de cache nunca falha a requisição.

### 4.7 Nomenclatura
- Código, identificadores e commits em inglês. Mensagens ao usuário, documentação e `summary` do OpenAPI em PT-BR.
- Arquivos em kebab-case com sufixo de papel: `users.service.ts`, `pg-errors.ts`.

---

## 5. Testes

| Tipo | Onde | Ferramenta | Regras |
|---|---|---|---|
| Unitário | `src/**/*.test.ts` ao lado do código | Vitest | Sem rede, sem banco, sem Redis. Use fakes de repositório/portas e relógio fixo |
| Integração | `test/integration/**/*.test.ts` | Vitest + PGlite (PostgreSQL em memória) + `app.inject()` | Aplica as migrations reais; cada arquivo usa banco novo |
| Contrato | gerado a partir do OpenAPI | Vitest | Garante que `/docs/json` é válido e contém todas as rotas |

Cobertura mínima obrigatória por mudança:
- Todo caso de uso: caminho feliz + cada regra de negócio que rejeita.
- Toda rota nova: 401 sem sessão, 403 sem escopo, 400 com payload inválido, sucesso.
- Toda regra de isolamento: usuário da organização A não lê nem altera dado da organização B.
- Bug corrigido = teste que falhava antes da correção.

Proibido: testes que dependem de ordem, de horário real, de `sleep` ou que chamam a API real do Auvo.

---

## 6. Checklist de verificação (obrigatório antes de concluir qualquer tarefa)

Copie no resumo final da tarefa e marque cada item. Item não aplicável = `N/A` com motivo.

**Build e qualidade**
- [ ] `pnpm --filter @zartic360/api typecheck` sem erros
- [ ] `pnpm --filter @zartic360/api lint` sem erros
- [ ] `pnpm --filter @zartic360/api test` todos verdes
- [ ] Sem `console.log`, `any` injustificado, `TODO` sem issue vinculada

**Segurança**
- [ ] Toda rota nova/alterada tem `config.access` com o menor escopo suficiente
- [ ] Toda consulta filtra por `organization_id` do principal
- [ ] Nenhum segredo em resposta, log, auditoria, URL ou teste
- [ ] Entradas validadas por Zod, com limites de tamanho (strings, arrays, arquivos)

**Banco**
- [ ] Migration gerada, revisada e reversível por uma migration seguinte (sem perda silenciosa de dados)
- [ ] Nomes de constraints/índices conforme §4.3; FKs indexadas
- [ ] Escritas multi-tabela em transação; auditoria na mesma transação

**Contratos e documentação**
- [ ] Schemas de resposta declarados; `/docs` exibe a rota com escopos e erros
- [ ] Especificação atualizada (`docs/spec/<módulo>.md` ou `SPEC.md`) se mudou requisito, regra, modelo ou contrato, com o fragmento `docs/changelog/unreleased/<branch>.md`
- [ ] ADR novo se alguma decisão arquitetural mudou; texto de ADR aceito intocado (correção só na Errata, §2.4)
- [ ] `.env.example` e `config/env.ts` atualizados se surgiu variável nova

**Operação**
- [ ] Ação sensível auditada (quem, o quê, antes/depois, quando, contexto)
- [ ] Logs úteis em falhas externas; métrica para integração nova
- [ ] Cache novo com TTL e invalidação documentados

---

## 7. Como trabalhar numa tarefa

1. Leia o arquivo do módulo em `docs/spec/` e as seções do `SPEC.md` que valem para todos os módulos. Se o requisito estiver ambíguo ou faltando, **proponha a alteração da spec antes de codar**.
2. Planeje: arquivos afetados, migration necessária, escopos, eventos de auditoria, testes.
3. Implemente na ordem schema/migration → repository → service + testes → routes + schemas → `<m>.module.ts` e a linha em `src/modules/index.ts` (só em módulo novo) → integração.
4. Rode o checklist §6.
5. Resuma: o que mudou, decisões tomadas, riscos, e o que ficou fora do escopo.

**Pare e pergunte** quando: a tarefa exigir apagar ou transformar dados existentes; mudar autenticação, autorização ou criptografia; adicionar serviço de infraestrutura; ou quando duas seções da documentação se contradizem.
