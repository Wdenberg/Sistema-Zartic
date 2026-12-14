# ADR-017 — Registrar os módulos da API por uma lista em `src/modules/index.ts`

| Campo | Valor |
|---|---|
| **Status** | Aceito |
| **Data** | 2026-12-11 |
| **Decisores** | Mantenedor do repositório (tarefa H02, aprovada em 2026-12-11) |
| **Relacionados** | [ADR-001](001-stack-e-arquitetura.md) · [ADR-006](006-rbac-escopos-fail-closed.md) (rota sem acesso derruba o boot) · `AGENTS.md` §3 · `docs/TAREFAS-RESTANTES.md` (H02) |

## 1. Contexto

O `createApp` montava cada módulo à mão no `app.ts`: importava repository, service e rotas e registrava as rotas com o prefixo. Todo módulo novo editava os mesmos dois trechos: a lista de imports e o bloco de registro no fim da função.

B07, B08 e B09 saíram da mesma base e conflitaram entre si nesses trechos. Os conflitos foram resolvidos à mão, empilhando as branches.

Restrições:
- a ordem de registro é parte do contrato de segurança: o guard e o error handler vêm antes de qualquer rota de módulo;
- nenhuma rota pode mudar de comportamento;
- sem dependência nova.

## 2. Decisão

**Cada módulo se monta num arquivo próprio, `<m>.module.ts`, e o `app.ts` registra a lista de `src/modules/index.ts`.**

- **Contrato** (`src/modules/module.ts`): `AppModule = { name, register(app, ctx) }`. O `register` cria o repository e o service com o que vem no `ctx` e registra as próprias rotas, com o prefixo.
- **Contexto** (`ModuleContext`): o que o núcleo monta para todos. Inclui env, banco, cache e storage com métricas, relógio, logger, métricas, mailer, o `fetch` do Auvo, o `AuthService`, o CSRF e os nomes de cookie. O `AuthService` fica no núcleo porque o guard depende dele.
- **Serviço usado por outro módulo:** o dono publica com `ctx.provide(nome, serviço)` e quem usa lê com `ctx.service(nome)`. Os nomes e os tipos ficam em `ModuleServices`. Hoje só `auvo`, publicado por `integrations/auvo` e usado por `operations`.
- **Lista:** `src/modules/index.ts` tem um import e uma linha por módulo, em ordem alfabética do nome. Branches que criam módulos diferentes mexem em linhas diferentes.
- **Núcleo:** o `app.ts` monta os plugins, o guard, o error handler, health e métricas e chama `registerModules(app, base, appModules)`.
- **Falha no boot** (a API não sobe): nome de módulo repetido, serviço publicado duas vezes ou serviço pedido antes de ser publicado.

## 3. Alternativas consideradas

| Alternativa | Prós | Contras | Motivo da rejeição |
|---|---|---|---|
| Lista explícita em `src/modules/index.ts` (escolhida) | Ordem e dependências visíveis; conflito raro e de uma linha; sem dependência nova | Ainda há um arquivo compartilhado | — |
| Descoberta automática (varrer `modules/*/*.module.ts` no boot ou `@fastify/autoload`) | Nenhum arquivo compartilhado | Esconde a ordem e as dependências; um módulo entra na API sem uma linha revisada; `@fastify/autoload` seria dependência nova | A lista é a revisão explícita de quem entra na API |
| Manter tudo no `app.ts` | Nada muda | Conflito em todo par de branches de módulo | É o problema a resolver |
| Contêiner de injeção de dependências (awilix, tsyringe) | Resolve a ordem sozinho | Dependência nova e resolução implícita, para 12 módulos | Custo maior que o problema |

## 4. Consequências

**Positivas**
- Módulo novo é um `<m>.module.ts` mais uma linha em `src/modules/index.ts`; o `app.ts` não muda.
- As dependências entre módulos ficam explícitas e são conferidas no boot.

**Negativas / custos aceitos**
- `src/modules/index.ts` continua compartilhado. Com uma linha por módulo, em ordem alfabética, o conflito é raro e se resolve numa linha.
- A ordem alfabética pode contrariar uma dependência futura: um módulo que precise do serviço de outro que vem depois no alfabeto não passa no teste de ordem. Nesse caso, revisar este ADR, por exemplo separando a criação do serviço do registro das rotas.
- Os catálogos JSON passam a ser validados no registro do módulo, ainda dentro do `createApp`. Catálogo inválido continua impedindo a API de subir.

**Riscos e mitigação**
| Risco | Probabilidade | Impacto | Mitigação |
|---|---|---|---|
| Módulo com rotas fora da lista (rotas que não sobem) | Baixa | Médio | `src/modules/index.test.ts`: todo diretório com `*.routes.ts` tem um `*.module.ts`, e todo `*.module.ts` está na lista |
| Rota registrada direto no `app.ts` ou por outro módulo | Baixa | Médio | ESLint: o `app.ts` não importa `*.routes` nem `*.module`; um `*.module.ts` não importa rotas de outro módulo; só `src/modules/index.ts` importa `*.module.ts` |
| Rota de módulo registrada antes do guard | Baixa | Alto | O `app.ts` chama `registerModules` depois do guard e do error handler; o fail-closed do ADR-006 continua valendo para toda rota |

## 5. Implementação e verificação

- PR B do H02 (`refactor/module-registry`): `src/modules/module.ts`, `src/modules/index.ts`, 12 arquivos `*.module.ts` e o `app.ts` só com o núcleo.
- Verificado:
  - o `/docs/json` (com as chaves ordenadas) e a lista de rotas do Fastify (`printRoutes` com hooks) ficaram idênticos antes e depois: mesmas rotas, escopos, tipos de credencial e hooks;
  - testes `src/modules/module.test.ts` (ordem, serviços publicados, falhas no boot) e `src/modules/index.test.ts` (lista completa e em ordem);
  - as regras do ESLint, conferidas com imports proibidos de propósito.
- Gatilhos de revisão: conflito frequente em `src/modules/index.ts`; dependência entre módulos que contrarie a ordem alfabética; necessidade de ligar ou desligar módulos por ambiente.

## 6. Referências

- `docs/TAREFAS-RESTANTES.md`, tarefa H02.
- `AGENTS.md` §3 (camadas e regras de dependência).
