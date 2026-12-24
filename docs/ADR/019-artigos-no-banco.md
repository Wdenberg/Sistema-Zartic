# ADR-019 — Guardar os Artigos 360 no banco, por organização

| Campo | Valor |
|---|---|
| **Status** | Aceito |
| **Data** | 2026-12-24 |
| **Decisores** | Proprietário Zartic (produto) |
| **Relacionados** | [ADR-006](006-rbac-escopos-fail-closed.md) · [ADR-009](009-cache-redis.md) §2 · `docs/spec/artigos-visao-geral.md` |

## 1. Contexto
Os 8 artigos vinham de um arquivo versionado com a API (`content/articles.json`), ficavam em memória e só mudavam com deploy (ADR-009 §2, linha "Catálogos/artigos"). A equipe precisa criar, alterar, desativar e excluir artigos sem depender de uma implantação.

## 2. Decisão
**Guardamos os Artigos 360 na tabela `articles` do PostgreSQL, por organização, editáveis por quem tem `articles:edit`.**

- `articles` deixa de ser módulo somente leitura. Nenhuma permissão gravada muda: a edição é concedida pelo administrador.
- O `id` da API continua sendo o endereço legível (`/articles/<id>`), guardado em `slug`. Os links existentes continuam valendo.
- A migration copia os 8 artigos para as organizações existentes. O arquivo fica só como conteúdo inicial de organização nova.
- Sem cache: são no máximo 200 linhas por organização, lidas por índice.
- Substitui o ADR-009 só na linha "Catálogos/artigos", na parte dos artigos. Os catálogos seguem em memória.

## 3. Alternativas consideradas
| Alternativa | Prós | Contras | Motivo da rejeição |
|---|---|---|---|
| **Tabela por organização (escolhida)** | Edição sem deploy, auditoria, revisão e isolamento iguais aos dos outros módulos | Mais uma tabela; correção no arquivo não chega a quem já existe | — |
| Manter o arquivo | Nada a fazer | Toda mudança exige deploy | Não atende o pedido |
| Arquivo fixo mais artigos do banco | Não migra conteúdo | Duas fontes; os 8 originais não podem ser editados | Confuso para quem edita |

## 4. Consequências
**Positivas:** a equipe mantém o próprio conteúdo, com histórico de quem mudou.

**Negativas:** a exclusão é definitiva, e a auditoria não guarda o texto; o backup do banco passa a ser a única cópia dos artigos novos.

## 5. Implementação e verificação
- `apps/api/src/modules/articles`, migration `0009_articles`.
- Testes: `articles.test.ts` (unitário e integração) e `migration-articles.test.ts`.
