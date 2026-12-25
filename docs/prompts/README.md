# Prompts de desenvolvimento assistido por IA

Sequência de tarefas para construir o backend (`apps/api`) e refatorar o front (`apps/web`) com agentes de IA. Cada arquivo é **uma tarefa = uma sessão do agente = um PR**.

## Como usar

1. Abra uma sessão nova do agente na raiz do repositório (ele precisa ler `AGENTS.md`, `SPEC.md`, `docs/spec/` e `docs/ADR/`).
2. Cole o **Bloco de contexto** abaixo e, em seguida, a seção **Prompt** do arquivo da tarefa.
3. Nas tarefas parametrizadas (F04, F06), troque `MÓDULO = <...>` por um único módulo.
4. Revise a entrega pelo checklist que o agente devolve, abra o PR (`DEVELOPER.md` §7) e só então passe à próxima tarefa.
5. Se o agente parar para perguntar, responda na mesma sessão. Se a resposta mudar requisito, o agente atualiza a especificação (`docs/spec/` ou `SPEC.md`) no mesmo PR.

### Bloco de contexto (cole antes de todo prompt)

```text
Você está trabalhando no repositório Zartic 360° (monorepo pnpm: apps/api = backend Node.js/TypeScript/Fastify/Zod/PostgreSQL; apps/web = front).
Antes de qualquer alteração, leia por inteiro: AGENTS.md, SPEC.md, o arquivo do módulo em docs/spec/ e os ADRs em docs/ADR/ citados na tarefa. Eles são normativos.
Regras desta sessão:
- Execute somente a tarefa abaixo. Não antecipe tarefas futuras nem refatore fora do escopo.
- Trabalhe numa branch própria (prefixos de DEVELOPER.md §7.1) com commits no padrão Conventional Commits.
- Rode typecheck, lint e testes antes de concluir. Não declare pronto o que não foi verificado.
- Nunca use dados reais de clientes, credenciais reais ou chamadas à API real do Auvo em testes.
- Se encontrar ambiguidade, contradição entre documentos ou necessidade de mudar uma decisão arquitetural, pare e pergunte.
- Entregue no formato pedido ao final do prompt.
```

## Ordem e dependências

```mermaid
flowchart LR
  B00[B00 Fundação] --> B01[B01 Usuários/convites] --> B02[B02 Contas de serviço/auditoria]
  B01 --> B03[B03 Clientes] --> B04[B04 Auvo: cliente/credenciais] --> B05[B05 Sync/atendimentos] --> B06[B06 Relatórios]
  B02 --> B07[B07 Processos]
  B02 --> B08[B08 Recrutamento]
  B05 --> B09[B09 Artigos/visão geral]
  B06 & B07 & B08 --> B10[B10 Migração D1] --> B11[B11 Endurecimento/release]
  B00 --> F00[F00 ADR-013 front] --> F01[F01 Build próprio] --> F02[F02 Cliente HTTP/sessão] --> F03[F03 Login/convite]
  B01 --> F03
  F03 --> F04[F04 Reescrever módulo ×N] --> F06[F06 Acabamento módulo ×N]
  F04 --> F05[F05 XSS/CSP]
  F04 --> F07[F07 E2E/a11y]
  B11 & F06 & F07 --> F08[F08 Corte]
```

Feature "Catálogo e Projetos" ([especificação](../spec/catalogo-projetos.md)). O ADR-020 (bibliotecas de planilha, imagem e PDF) sai do B12 como proposto e precisa ser aceito pelo mantenedor antes de B13, B15 e B16:

```mermaid
flowchart LR
  B12[B12 Catálogo base] --> ADR{{ADR-020 aceito}}
  B12 --> B14[B14 Projetos]
  ADR --> B13[B13 Importação]
  ADR & B14 --> B15[B15 Fotos]
  B14 & B15 & ADR --> B16[B16 Exportação]
  B12 --> F09[F09 Telas do catálogo]
  B13 & F09 --> F10[F10 Tela de importação]
  B14 & F09 --> F11[F11 Telas de projetos]
  B16 -. menu Exportar .-> F11
  B15 & F11 --> F12[F12 Tela de fotos]
```

Backend e front andam em paralelo a partir do B00. Cada execução do **F04** depende do módulo de backend correspondente. A ordem dos módulos no front está no ADR-013 §2.10 (`admin` é o piloto):

| F04 / F06 — módulo | Depende de |
|---|---|
| `admin` | B01, B02 |
| `clientes` | B03 |
| `atendimentos-integracoes` | B04, B05 |
| `relatorios` | B06 |
| `processos` | B07 |
| `recrutamento` | B08 |
| `artigos-visao-geral` | B09 |

## Índice

### Backend
| Tarefa | Entrega |
|---|---|
| [B00](backend/B00-fundacao.md) | App, plugins, error handler, health/metrics/docs, CLIs, Docker/Compose, lint, testes da fundação |
| [B01](backend/B01-admin-usuarios-convites.md) | Administração de usuários e convites |
| [B02](backend/B02-contas-servico-e-auditoria.md) | Contas de serviço e consulta da auditoria |
| [B03](backend/B03-clientes.md) | Clientes (listagem, cadastro, importação) |
| [B04](backend/B04-auvo-credenciais-cliente.md) | Cliente Auvo portado, credenciais cifradas, pré-visualização |
| [B05](backend/B05-sincronizacao-atendimentos.md) | Sincronização por competência e atendimentos |
| [B06](backend/B06-relatorios.md) | Relatórios, revisões, notas, CSV |
| [B07](backend/B07-processos-anexos.md) | Processos, etapas e anexos (porta `ObjectStorage`) |
| [B08](backend/B08-recrutamento.md) | Recrutamento + importação por conta de serviço |
| [B09](backend/B09-artigos-visao-geral.md) | Artigos e visão geral agregada |
| [B10](backend/B10-migracao-d1.md) | Migração de dados D1 → PostgreSQL |
| [B11](backend/B11-endurecimento-e-release.md) | Segurança, carga, backup, Caddy, CI, release |
| [B12](backend/B12-catalogo-base.md) | Catálogo: fornecedores, categorias, produtos e ofertas; ADR de bibliotecas |
| [B13](backend/B13-catalogo-importacao.md) | Importação de planilha de preços por fornecedor |
| [B14](backend/B14-projetos.md) | Projetos: numeração, itens, congelamento e totais |
| [B15](backend/B15-projetos-fotos.md) | Fotos do projeto |
| [B16](backend/B16-projetos-exportacao.md) | Exportação: PDF Gold/Premium e Excel interno |

### Front-end
| Tarefa | Entrega |
|---|---|
| [F00](frontend/F00-estrategia-do-front-adr-013.md) | ADR-013 com a estratégia de refatoração (aceito em 2026-12-13: Vite + React + TypeScript, módulo a módulo) |
| [F01](frontend/F01-infra-build-e-hospedagem.md) | Sair da hospedagem Sites; build Vite; proxy `/api` |
| [F02](frontend/F02-cliente-http-e-sessao.md) | Cliente HTTP único, tipos do OpenAPI, CSRF, refresh single-flight |
| [F03](frontend/F03-login-convite-e-autorizacao-na-ui.md) | Login, convite, logout, shell em React, menus por escopo |
| [F04](frontend/F04-migrar-chamadas-por-modulo.md) | Reescrever as telas em React contra os endpoints novos (por módulo) |
| [F05](frontend/F05-seguranca-xss-e-csp.md) | Auditoria de XSS, lint de `innerHTML`, CSP |
| [F06](frontend/F06-modularizacao-typescript.md) | Acabamento: acessibilidade, testes e bundle (por módulo) |
| [F07](frontend/F07-testes-e2e-e-acessibilidade.md) | Playwright E2E + axe |
| [F08](frontend/F08-corte-e-desligamento.md) | Runbook de entrada em produção e rollback |
| [F09](frontend/F09-catalogo-telas.md) | Telas do catálogo (produtos, fornecedores, categorias) |
| [F10](frontend/F10-catalogo-importacao.md) | Tela de importação de planilha |
| [F11](frontend/F11-projetos-telas.md) | Área de projetos e tela do projeto |
| [F12](frontend/F12-projetos-fotos.md) | Envio e organização das fotos |

## Boas práticas ao revisar a entrega do agente

- Confira se cada rota nova aparece em `/docs` com os escopos corretos.
- Peça a saída dos comandos de verificação, não só a afirmação de que passaram.
- Desconfie de testes que só cobrem o caminho feliz: o prompt exige as rejeições.
- Se o agente mudou a especificação (`SPEC.md` ou `docs/spec/`), leia o diff da spec antes do diff do código.
