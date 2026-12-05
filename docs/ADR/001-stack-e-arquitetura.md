# ADR-001 — Extrair um backend Node.js/TypeScript próprio (Fastify + Zod + PostgreSQL) com autenticação por cookies JWT e RBAC por escopo

| Campo | Valor |
|---|---|
| **Status** | Aceito |
| **Data** | 2026-12-02 |
| **Decisores** | Proprietário Zartic (produto), arquiteto responsável |
| **Relacionados** | `SPEC.md` §§2, 5, 7, 8 · `AGENTS.md` §§2–4 · Detalhado em ADR-002 a ADR-012 ([índice](README.md)) |

## 1. Contexto

O Zartic 360° nasceu como um *Site* hospedado na plataforma Sites (OpenAI), sobre Cloudflare Workers:

- **Runtime acoplado:** Next.js 16 via *vinext* em Workers, usando `cloudflare:workers`, **D1 (SQLite)** e **R2**.
- **Sem autenticação própria:** a identidade vem de headers injetados pela hospedagem (`oai-authenticated-user-*`, login ChatGPT).
- **API monolítica:** 3 rotas *catch-all* com cadeias de `if (path === ...)`, validação manual (Zod instalado, mas sem uso) e SQL cru sobre colunas `payload` em JSON textual.
- **Ativos valiosos:** regras de negócio maduras (RBAC por módulo, revisões de relatório, processos com prazos, recrutamento), cliente Auvo robusto (paginação, renovação de JWT, tratamento de 401/403/429) e cofre AES-256-GCM.
- **Lacunas:** sem documentação de API, sem Docker, sem cache, sem métricas, sem test runner, auditoria apenas para alterações de acesso.

Decisões do proprietário (2026-12-02):
1. Autenticação própria com **e-mail e senha (argon2id) e entrada por convite**.
2. Front e backend rodam **no servidor da empresa**, no mesmo domínio; migração para nuvem no futuro.
3. D1 → **PostgreSQL**; R2 → **S3 compatível** (MinIO local, R2 em produção); `env.*` → configuração tipada.
4. A API **sempre** checa se o escopo do chamador permite a operação, inclusive para integrações máquina-a-máquina.

Requisitos não funcionais: rodar em servidor próprio com Docker, portabilidade para nuvem, auditoria de ações sensíveis, observabilidade e equipe pequena (manutenção simples, tipagem forte).

## 2. Decisão

**Construímos `apps/api`, um backend Node.js 22 + TypeScript independente da hospedagem, com a stack e as regras abaixo, e migramos o front para consumi-lo módulo a módulo (padrão *strangler*).**

### 2.1 Stack
| Camada | Escolha | Versão base |
|---|---|---|
| Runtime | Node.js LTS | 22.x |
| Linguagem | TypeScript `strict`, ESM | 5.9 |
| HTTP | Fastify | 5.x |
| Validação/contratos | Zod + `fastify-type-provider-zod` (valida entrada **e** saída) | Zod 4.x |
| Documentação | `@fastify/swagger` + `@fastify/swagger-ui` (OpenAPI 3 gerado dos schemas Zod) em `/docs` | — |
| Banco | PostgreSQL | 16 |
| ORM/migrations | Drizzle ORM + drizzle-kit (SQL versionado em `apps/api/migrations`) | 0.45 / 0.31 |
| Cache, rate limit, revogação | Redis (ioredis); fallback em memória só em dev/test | 7 |
| Arquivos | S3 API (`@aws-sdk/client-s3`): MinIO local, Cloudflare R2 em produção | — |
| Senhas | argon2id (m=64 MiB, t=3, p=1) | — |
| Tokens | JWT HS256 (`jose`) para acesso; token opaco de 256 bits para refresh | — |
| Logs/métricas | pino (JSON) + `prom-client` | — |
| Testes | Vitest; PGlite para integração com as migrations reais | — |
| Empacotamento | Docker multi-stage + Docker Compose (Postgres, Redis, MinIO) | — |

### 2.2 Arquitetura
- **Monólito modular** em camadas: `routes → service → repository/ports → infra`. Um diretório por contexto de negócio (`modules/<m>`).
- Dependências externas (Auvo, S3, cache, relógio, e-mail) entram por **portas** injetadas, o que permite testes unitários sem rede nem banco.
- **Multi-tenant por `organization_id`** em todas as tabelas de negócio. O tenant vem sempre do principal autenticado.
- Escritas multi-tabela via **unidade de trabalho** (transação), com auditoria na mesma transação.
- **Envelope de erro único** com códigos estáveis. SQLSTATE do PostgreSQL é traduzido centralmente.

### 2.3 Autenticação e sessão
- Login por e-mail + senha. Usuários entram **somente por convite** (token de uso único, 72 h, guardado como SHA-256).
- **Access token**: JWT de **15 min** em cookie `__Host-zartic_at` (`HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/`). Claims `sub`, `org`, `pv` (versão de permissões), `sid` (sessão).
- **Refresh token**: opaco, **14 dias** deslizantes, teto absoluto de **30 dias** por sessão, em cookie `__Secure-zartic_rt` com `Path=/api/auth`. **Rotacionado a cada uso**. Reapresentar um token já rotacionado (fora da janela de 10 s entre abas) **revoga a família inteira**.
- **Revogação imediata**: logout, reuso detectado e suspensão marcam a sessão como revogada no Redis. Mudança de permissão incrementa `permission_version`, e o access token antigo deixa de valer na requisição seguinte.
- **CSRF**: `SameSite=Strict` + checagem de `Origin`/`Referer` + *double-submit* assinado (cookie `__Host-zartic_csrf` + header `X-CSRF-Token` com HMAC da sessão).
- **CORS**: desligado por padrão (mesma origem). Origens extras só por allowlist explícita, com `credentials: true` e nunca `*`.
- **Bloqueio**: 5 senhas erradas → 15 min. Rate limit específico em `/api/auth/*`.
- **TLS** terminado no proxy reverso, com HSTS. A API confia apenas no proxy configurado em `TRUST_PROXY`.

### 2.4 Autorização (RBAC por escopo)
- A matriz por usuário (módulo × `none|view|edit`) da versão atual é preservada e convertida em **escopos** `<módulo>:view|edit`. Editar implica visualizar. O papel `owner` tem todos.
- **Toda rota declara `config.access`**. Rota sem declaração impede a API de iniciar (*fail-closed*).
- **Contas de serviço** (robôs/integrações) autenticam com `Authorization: Bearer zsk_<prefixo>_<segredo>`, têm escopos explícitos (incluindo escopos exclusivos como `recruitment:import`) e só acessam rotas que permitem `principals: ['service']`. Isso substitui o importador anônimo `/api/recruitment-service`.
- Regras finas dependentes do registro (ex.: setor "DP e RH" exige `peopleProcesses`) são checadas também no service.

## 3. Alternativas consideradas

| Alternativa | Prós | Contras | Motivo da rejeição |
|---|---|---|---|
| **Fastify + Zod + Drizzle (escolhida)** | Rápido, tipagem ponta a ponta, OpenAPI gerado do mesmo schema que valida, Drizzle já usado no projeto, SQL previsível | Menos "convenção pronta" que frameworks opinativos | — |
| Manter Workers + D1 nos Sites | Zero migração de infra | Preso à hospedagem e à identidade ChatGPT; SQLite; limites de subrequest/CPU (sync Auvo limitada a 40 páginas); incompatível com o servidor da empresa | Contraria as decisões 1–3 |
| NestJS | Estrutura e DI prontas, ecossistema amplo | Decorators/reflection, mais cerimônia para equipe pequena; integração com Zod menos direta | Custo de complexidade sem ganho proporcional |
| Express | Muito conhecido | Sem validação/serialização por schema nativa, desempenho inferior, tipagem fraca | Exigiria montar o que o Fastify já oferece |
| Prisma | DX excelente, migrations automáticas | Engine binária, SQL menos controlável, reescrita do schema existente | Drizzle já está no projeto e gera SQL revisável |
| Sessão server-side (cookie com ID opaco, sem JWT) | Revogação trivial | Consulta ao store a cada requisição | O requisito pede JWT; o cache de principal + `permission_version` dá revogação equivalente |
| Tokens em `localStorage` + header `Authorization` | Sem CSRF | Exposto a XSS (front atual usa `innerHTML` extensivamente) | Requisito de cookies `HttpOnly` |
| OIDC (Google/Microsoft) | Sem senhas locais | Depende de provedor externo; nem todos os colaboradores têm conta corporativa | Decisão do proprietário: e-mail e senha com convite |

## 4. Consequências

**Positivas**
- Independência de hospedagem: o mesmo `docker compose` roda no servidor da empresa e, depois, em nuvem.
- Contrato único: o schema Zod valida, tipa e documenta.
- Segurança auditável: escopo explícito por rota, sessões revogáveis, trilha de auditoria transacional.
- Testabilidade: regras de domínio testadas sem infraestrutura; integração com PostgreSQL real em memória (PGlite).

**Negativas / custos aceitos**
- A equipe passa a operar PostgreSQL, Redis, MinIO/R2, backups, TLS e atualizações de SO.
- Migração de dados D1 → PostgreSQL e recriptografia das credenciais Auvo (o AAD do cofre usa o `owner_id` antigo).
- O front precisa de adaptação: `credentials: 'include'`, header CSRF, renovação em 401 e telas de login e de aceite de convite.
- Gestão de senhas própria: política, bloqueio, convites e, no futuro, recuperação de senha por e-mail (SMTP).

**Riscos e mitigação**
| Risco | Prob. | Impacto | Mitigação |
|---|---|---|---|
| Vazamento de `JWT_SECRET` | Baixa | Alto | Segredo fora do repositório; rotação planejada (troca invalida todas as sessões); acesso restrito ao servidor |
| Redis indisponível | Média | Médio | Cache nunca derruba a requisição; principal recarregado do banco; access token curto limita a janela |
| Divergência entre front e API durante a migração | Média | Médio | Migração por módulo, contrato no OpenAPI, homologação lado a lado |
| Perda de dados na migração D1 | Baixa | Alto | Script idempotente, contagem e checksums por tabela, ensaio em cópia, D1 mantido somente leitura até o aceite |
| Servidor único (sem HA) | Média | Alto | Backups diários do PostgreSQL com teste de restauração; healthchecks; plano de nuvem |

## 5. Implementação e verificação

1. Fundação (`apps/api`): env tipado, schema + migration baseline, crypto, cache, storage, guard de escopo, auth, auditoria, observabilidade, Swagger, Docker.
2. Módulos na ordem: usuários/admin → clientes → atendimentos/sync Auvo → relatórios → processos → recrutamento → artigos.
3. Script de migração D1 → PostgreSQL e recriptografia do cofre.
4. Adaptação do front e corte.

**Verificações automáticas:**
- o boot falha com rota sem `config.access` ou env inválido;
- o CI roda typecheck, lint, testes e `drizzle-kit check`;
- testes de integração cobrem 401/403/CSRF/isolamento entre organizações.

**Gatilhos de revisão:**
- mais de uma réplica da API (rever cache do JWT Auvo e filas);
- exposição pública fora da rede da empresa (rever rate limit, WAF, 2FA);
- adoção de SSO corporativo.

## 6. Referências

- OWASP: Password Storage, CSRF Prevention, Session Management e JWT Cheat Sheets
- NIST SP 800-63B (política de senhas)
- RFC 6265bis (prefixos de cookie `__Host-`/`__Secure-`, `SameSite`)
- Documentação: Fastify, Zod, Drizzle ORM, PostgreSQL 16
