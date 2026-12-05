# B09 — Artigos e visão geral

**Pré-requisitos:** B05
**Leitura obrigatória do agente:** `SPEC.md` RF-70, §8.6 (`/api/articles`, `/api/overview`), §9

---

## Prompt

- `GET /api/articles` (`articles:view`): conteúdo estático versionado em `src/modules/articles/content/` (porte do legado), carregado em memória e validado por Zod.
- `GET /api/overview` (`home:view`): apenas agregados (clientes ativos, atendimentos do mês por tipo, sincronizações com falha, processos atrasados se houver `processes:view`). Cache `overview:v1:{orgId}` com TTL de 60 s; as invalidações já existem nos módulos B03/B05. Somente consultas agregadas com índices existentes. Verifique os planos com `EXPLAIN` nos testes de integração e documente no resumo.
- Remova do caminho crítico qualquer equivalente ao antigo `GET /api/internal/data`: nenhuma rota pode devolver a base inteira.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na documentação. Se alguma mudou requisito ou contrato, o `SPEC.md` já deve estar atualizado no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Se algo neste prompt contradisser o `AGENTS.md`, o `SPEC.md` ou um ADR, **pare e pergunte** antes de implementar.
