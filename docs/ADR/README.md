# Registros de Decisão Arquitetural (ADR)

Cada arquivo registra **uma** decisão arquitetural: contexto, decisão, alternativas e consequências. O texto de um ADR aceito não é editado (`AGENTS.md` §2.4). Correção de texto vai na seção "Errata" do próprio ADR (ver "Como corrigir o texto de um ADR aceito"). Para mudar uma decisão, crie um novo ADR e marque o anterior como "Substituído por ADR-NNN".

## Índice

| Nº | Decisão | Status | Data |
|---|---|---|---|
| [000](000-template.md) | Template | — | — |
| [001](001-stack-e-arquitetura.md) | Extrair backend Node.js/TypeScript próprio (visão geral da stack e da arquitetura) | Aceito | 2026-12-02 |
| [002](002-postgresql-drizzle-migrations.md) | PostgreSQL 16 + Drizzle ORM + migrations SQL versionadas | Aceito | 2026-12-02 |
| [003](003-autenticacao-email-senha-convite.md) | Autenticação por e-mail e senha (argon2id) com entrada por convite | Aceito · parcialmente substituído pelo [016](016-recuperacao-de-acesso-pelo-operador.md) na recuperação de acesso | 2026-12-02 |
| [004](004-sessao-jwt-refresh-cookies.md) | JWT de acesso curto + refresh opaco rotativo em cookies HttpOnly | Aceito | 2026-12-02 |
| [005](005-csrf-cors-mesma-origem.md) | CSRF em três camadas; CORS desligado por padrão | Aceito | 2026-12-02 |
| [006](006-rbac-escopos-fail-closed.md) | RBAC por escopo, declaração obrigatória por rota, contas de serviço | Aceito | 2026-12-02 |
| [007](007-auditoria-transacional.md) | Auditoria append-only na mesma transação | Aceito | 2026-12-02 |
| [008](008-observabilidade.md) | Logs pino, correlation ID, Prometheus e healthchecks | Aceito | 2026-12-02 |
| [009](009-cache-redis.md) | Redis cache-aside com TTL e invalidação explícita | Aceito · parcialmente substituído pelo [019](019-artigos-no-banco.md) nos artigos | 2026-12-02 |
| [010](010-armazenamento-s3.md) | Arquivos via API S3 (MinIO local, R2 produção) | Aceito · substituído pelo [015](015-armazenamento-disco-local.md) no local de armazenamento (antes, parcialmente pelo [014](014-s3-local-seaweedfs.md)) | 2026-12-02 |
| [011](011-implantacao-servidor-empresa.md) | Implantação no servidor da empresa, mesma origem, Compose + proxy TLS | Aceito | 2026-12-02 |
| [012](012-envelope-erros-contratos.md) | Contratos Zod/OpenAPI e envelope único de erro | Aceito | 2026-12-02 |
| [013](013-estrategia-frontend.md) | Migrar o front, módulo a módulo, para uma SPA estática Vite + React + TypeScript na mesma origem da API | Aceito · errata em §7 (E1 a E4) | 2026-12-13 |
| [014](014-s3-local-seaweedfs.md) | S3 local com SeaweedFS no lugar do MinIO (produção segue no R2) | Aceito · parcialmente substituído pelo [015](015-armazenamento-disco-local.md) (SeaweedFS só no profile `s3`) | 2026-12-05 |
| [015](015-armazenamento-disco-local.md) | Arquivos em disco local no servidor da empresa e em dev; S3 só na migração para a nuvem | Aceito | 2026-12-07 |
| [016](016-recuperacao-de-acesso-pelo-operador.md) | Recuperação de acesso por link reemitido pelo operador (CLI `user:reinvite`) | Aceito | 2026-12-10 |
| [017](017-registro-de-modulos.md) | Registro dos módulos da API por uma lista em `src/modules/index.ts` | Aceito | 2026-12-11 |
| [018](018-csrf-refresh-logout-sem-sessao.md) | Exigir o CSRF em refresh e logout só quando há cookie de refresh (altera o ADR-005 §2.3) | Proposto | 2026-12-13 |
| [019](019-artigos-no-banco.md) | Guardar os Artigos 360 no banco, por organização (altera o ADR-009 §2 nos artigos) | Aceito | 2026-12-24 |
| [020](020-bibliotecas-planilhas-imagens-pdf.md) | Usar read-excel-file, write-excel-file, csv-parse, sharp e pdfmake para planilhas, imagens e PDF | Aceito | 2026-12-25 |
| [021](021-excel-de-cotacao-pelo-modelo.md) | Preencher o modelo de cotação da empresa e gravar o Excel com senha, com código próprio | Aceito | 2026-12-29 |

## Como propor um novo ADR

1. Copie `000-template.md` para `NNN-titulo-em-kebab-case.md`, usando o próximo número livre.
2. Preencha com status **Proposto** e abra um PR com o prefixo `docs/` (ver `DEVELOPER.md` §7).
3. Após a aprovação, mude o status para **Aceito**, atualize este índice e, se for o caso, marque o ADR substituído.
4. Se a decisão mudar requisitos, contratos ou regras, atualize também o `SPEC.md` e o `AGENTS.md` no mesmo PR.

## Como corrigir o texto de um ADR aceito (errata)

As seções de um ADR aceito ficam como foram aprovadas. Só mudam três coisas: o campo **Status**, uma seção **Errata** (a última do arquivo) e os marcadores que apontam para ela.

1. **Confira se é correção de texto:** omissão, ambiguidade, erro de fato ou detalhe que o próprio ADR deixou para uma tarefa. Se a correção muda o que foi decidido (escolha, alternativa, regra), é um ADR novo. Na dúvida, pergunte ao mantenedor.
2. **Acrescente uma entrada à seção Errata,** criando a seção se ela não existir. Cada entrada leva:
   - número (`E1`, `E2`…), data, seção corrigida e origem (tarefa, branch ou commit);
   - o trecho como foi aceito ("Onde se lê");
   - a correção ("Leia-se");
   - por que não muda a decisão.
3. **Status:** "Aceito · errata em §N (E1 a En)", no ADR e no índice acima.
4. **Marcador junto ao trecho corrigido:**
   - logo depois do parágrafo ou do item afetado, acrescente uma linha só com *→ ver Errata En (§N)*, com o recuo do item para continuar dentro dele na lista;
   - o texto aceito não muda: nem uma palavra, nem a marca no fim da linha. Um `git diff <commit do aceite> -- <ADR>` mostra só linhas acrescentadas, fora a linha do status;
   - um trecho corrigido por mais de uma entrada leva um marcador para cada uma.

Exemplo: [ADR-013](013-estrategia-frontend.md) §7.

**Quando escrever um ADR:**
- adicionar ou trocar tecnologia de infraestrutura (banco, cache, fila, storage, proxy);
- mudar autenticação, autorização, criptografia ou gestão de sessão;
- mudar a estrutura de camadas e módulos ou as convenções de banco;
- mudar a forma de implantar, ou introduzir um serviço novo.

**Gatilhos de revisão já registrados:**
- mais de uma réplica da API (ADR-004, 009, 015);
- exposição fora da rede da empresa (ADR-003, 011, 016);
- SSO corporativo (ADR-003);
- migração para a nuvem (ADR-010, 011, 015);
- volume de arquivos acima da capacidade do servidor (ADR-015).
