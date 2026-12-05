# ADR-006 — Autorizar por escopos derivados de RBAC, com declaração obrigatória por rota e contas de serviço

| Campo | Valor |
|---|---|
| **Status** | Aceito |
| **Data** | 2026-12-02 |
| **Decisores** | Proprietário Zartic (produto), arquiteto responsável |
| **Relacionados** | [ADR-001](001-stack-e-arquitetura.md) · `SPEC.md` §2.1, RN-03–06, RN-10, RN-47 |

## 1. Contexto
A versão atual tem um RBAC por módulo (`none/view/edit`) checado com `requirePermission` espalhado em `if`s; esquecer uma checagem libera a rota. O importador de recrutamento (`/api/recruitment-service`) confia na *ausência* de identidade. Decisão do proprietário: a API sempre checa se o escopo permite a operação.

## 2. Decisão
**Toda operação exige um escopo explícito. A matriz de permissões do usuário é convertida em escopos, contas de serviço recebem escopos diretamente, e uma rota sem declaração impede a API de iniciar.**

- **Escopos:** `<módulo>:view` e `<módulo>:edit`. Editar implica visualizar; módulos somente leitura só têm `:view`. Escopos exclusivos de serviço (ex.: `recruitment:import`).
- **Papel `owner`:** todos os escopos; protegido contra edição e suspensão pelo menu.
- **Declaração por rota** em `config.access`, com os helpers `can(...)` (todos), `canAny(...)` (qualquer um), `authenticated()` e `publicRoute()`. O hook `onRoute` lança erro no boot se faltar.
- **Ordem do guard (`onRequest`):** Origin → autenticação (cookie ou chave) → tipo de principal → CSRF → escopo. Falha de escopo → 403, com log `access_denied`.
- **Contas de serviço:**
  - chave `zsk_<prefixo>_<segredo>` (o prefixo localiza o registro; o segredo é guardado só em SHA-256 e comparado em tempo constante);
  - só acessam rotas com `principals: ['service']`;
  - podem expirar, ser revogadas e ter o último uso registrado.
- **Regras dependentes do registro** (ex.: processo do setor DP exige `peopleProcesses`) são checadas também no service.
- **Tenant:** `organization_id` vem sempre do principal; toda consulta filtra por ele.
- O OpenAPI mostra automaticamente os escopos exigidos em cada rota.

## 3. Alternativas consideradas
| Alternativa | Prós | Contras | Motivo da rejeição |
|---|---|---|---|
| **Escopos + fail-closed (escolhida)** | Esquecimento vira erro de boot; mesmo modelo para usuários e máquinas | Requer disciplina de nomes | — |
| Checagens manuais por rota (atual) | Flexível | Fácil esquecer; difícil auditar | Fail-open |
| ABAC/políticas (OPA, Casbin) | Muito expressivo | Complexidade excessiva para 10 módulos | Desproporcional |
| Papéis fixos sem matriz | Simples | Perde a matriz que o negócio já usa | Regressão funcional |

## 4. Consequências
**Positivas:** nenhuma rota nasce aberta por engano; permissões auditáveis no OpenAPI; robôs com privilégio mínimo.

**Negativas:** novos módulos exigem atualizar o catálogo de escopos; regras finas continuam no service.

| Risco | Prob. | Impacto | Mitigação |
|---|---|---|---|
| Escopo amplo demais numa rota | Média | Médio | Revisão via checklist `AGENTS.md §6`; testes 403 por rota |
| Chave de serviço vazada | Baixa | Alto | Escopos mínimos, expiração, revogação imediata, auditoria |

## 5. Implementação e verificação
- `modules/access/permissions.ts`, `guard.plugin.ts`, `principal.ts`; tabela `service_accounts`.
- Testes: boot falha sem `config.access`; 403 sem escopo; serviço barrado em rota só de usuário; isolamento entre organizações.
