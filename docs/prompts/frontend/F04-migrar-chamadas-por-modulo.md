# F04 — Reescrever as telas do módulo em React contra os endpoints novos (rodar uma vez por módulo)

**Pré-requisitos:** F02, F03 e o módulo correspondente do backend concluído
**Leitura obrigatória do agente:** endpoints e contratos de cada módulo em `docs/spec/`; esta tabela de correspondência; ADR-013 (§2.2 a §2.9)

---

## Prompt

Migre **somente o módulo indicado** em `MÓDULO = <admin | clientes | atendimentos-integracoes | relatorios | processos | recrutamento | artigos-visao-geral>`. Migrar é **reescrever as telas do módulo em React** contra os endpoints novos (ADR-013 §2.9), em `apps/web/src/modules/<diretório>/` (o diretório de cada módulo está no ADR-013 §2.2), usando os tipos gerados e o cliente do F02. Não adapte o script legado aos contratos novos: ele sai neste PR. A ordem dos módulos está no ADR-013 §2.10.

| Chamada legada | Endpoint novo | Observação |
|---|---|---|
| `api('access')` | `GET /api/auth/me` | Já feito no F03 |
| `api('data')` | `GET /api/customers`, `GET /api/operations`, `GET /api/integrations/auvo/sync-state`, `GET /api/overview` | **Não existe mais "baixar tudo"**: carregue sob demanda e paginado |
| `api('customers', …)` | `POST /api/customers` · `POST /api/customers/import` | |
| `api('auvo/configure')` | `PUT /api/integrations/auvo/credentials` | Nunca reexibir os campos salvos |
| `api('auvo/customers-preview')` | `POST /api/integrations/auvo/customers-preview` | |
| `api('auvo/operations')` | `POST /api/integrations/auvo/sync` | Um recurso por chamada (tasks/tickets) |
| `api('auvo/technical-detail')` | `POST /api/operations/{id}/technical-detail` | |
| `api('reports/review')` | `PUT /api/reports/reviews/{operationId}` | Enviar `revision`; tratar 409 |
| `api('reports/notes')` | `PUT /api/reports/{customerId}/notes` | Enviar `revision` |
| `api('articles')` | `GET /api/articles` | |
| `api('admin/users' …)` | `/api/admin/users*` | Convite devolve link para copiar |
| processes `create` / `run/{id}` / `step` / `upload` / `file` / `members` | `POST /api/processes` · `GET /api/processes/{id}` · `PATCH …/steps/{stepId}` · `POST …/files` · `GET /api/processes/files/{id}` · `GET /api/processes/assignees` | Upload multipart |
| recruitment `candidate` / `questionnaire-import` / `assessment-review` / `settings` | `/api/recruitment/candidates` · `/questionnaires/import` · `/assessments/{id}/review` · `/settings` | `import` passa a ser só da conta de serviço |

### Regras
- `api.ts` do módulo com as funções tipadas e as chaves de consulta; os componentes usam só essas funções. Estado de servidor no TanStack Query, como no ADR-013 §2.5.
- Rota `/<módulo>` (id do `SPEC.md` §2.1) carregada sob demanda, com o redirecionamento de `/#/<módulo>` e o menu do shell apontando para ela (ADR-013 §2.3 e §2.6). Busca livre e dado pessoal fora da URL.
- Listas com paginação por cursor ("carregar mais" ou rolagem), filtros enviados à API e não aplicados no cliente sobre a base inteira.
- Concorrência: guarde `revision` de cada entidade editável. Em `409 REVISION_CONFLICT`, mostre "Este registro mudou em outra sessão" com a opção de recarregar, sem perder o texto digitado.
- Cálculos de relatório que passaram para o backend (B06) devem ser **removidos** do front, e a tela consome o resultado pronto. Não mantenha duas implementações.
- Estados de carregamento, vazio e erro em toda tela migrada.
- Só JSX: nada de `innerHTML` nem `dangerouslySetInnerHTML` (ADR-013 §2.7). URL vinda de dado só por `safeExternalUrl()`.
- Ao terminar o módulo, tire do `index.html` o script legado dele e apague o código legado que ele deixou de usar, inclusive os dados fictícios do modo demonstração (ADR-013 §2.13).

### Testes
- Playwright do fluxo principal do módulo.
- Teste de 403 (usuário sem escopo não vê a ação; se forçar a chamada, recebe a mensagem correta).
- Testes de componente (Vitest + Testing Library): estados de carregamento, vazio e erro, `400` virando erro de campo e `409` (ADR-013 §2.8).

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na documentação. Se alguma mudou requisito ou contrato, a especificação (`docs/spec/` ou `SPEC.md`) já deve estar atualizada no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Se algo neste prompt contradisser o `AGENTS.md`, o `SPEC.md` ou um ADR, **pare e pergunte** antes de implementar.
