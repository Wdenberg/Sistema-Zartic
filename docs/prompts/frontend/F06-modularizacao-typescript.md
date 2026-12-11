# F06 — Modularizar e tipar o código legado (rodar por módulo)

**Pré-requisitos:** F04 do módulo correspondente
**Leitura obrigatória do agente:** ADR-013; `AGENTS.md` §4

---

## Prompt

Para `MÓDULO = <...>`, converta os scripts legados correspondentes em módulos TypeScript (ou componentes, conforme a opção aprovada no ADR-013):
- Sem estado global (`window.Zartic*`): estado de servidor via a camada de dados do ADR-013; estado de UI local ao módulo.
- Estrutura `apps/web/src/modules/<módulo>/` com `pages/`, `components/`, `api.ts` (funções tipadas que usam o cliente do F02) e `*.test.ts`.
- Funções puras que continuarem no front (formatação, máscaras, validação de formulário espelhando os schemas da API) com testes unitários Vitest.
- Acessibilidade: rótulos em todos os campos, foco gerenciado em modais (`<dialog>`), navegação por teclado, contraste mantido.
- Remova o `<script>` legado do `index.html` quando o módulo estiver 100% migrado.
- O bundle não pode crescer mais que 15% em relação ao legado do módulo. Reporte os tamanhos antes e depois.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na documentação. Se alguma mudou requisito ou contrato, a especificação (`docs/spec/` ou `SPEC.md`) já deve estar atualizada no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Se algo neste prompt contradisser o `AGENTS.md`, o `SPEC.md` ou um ADR, **pare e pergunte** antes de implementar.
