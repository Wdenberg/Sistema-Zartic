# F06 — Acabamento do módulo migrado: acessibilidade, testes e bundle (rodar por módulo)

**Pré-requisitos:** F04 do módulo correspondente
**Leitura obrigatória do agente:** ADR-013 (§2.5, §2.8, §2.9 e §2.12); `AGENTS.md` §4

---

## Prompt

Para `MÓDULO = <...>`, faça o acabamento do módulo que a F04 já reescreveu em React (ADR-013 §2.9):
- Sem estado global: nenhum `window.Zartic*` do módulo, e saem as pontes que só ele usava. Estado de servidor no TanStack Query; estado de UI local ao módulo (ADR-013 §2.5).
- Estrutura conferida: `apps/web/src/modules/<diretório>/` com `pages/`, `components/`, `api.ts` (funções tipadas que usam o cliente do F02) e os testes.
- Funções puras que continuarem no front (formatação, máscaras, validação de formulário espelhando os schemas da API) com testes unitários Vitest.
- Acessibilidade: rótulos em todos os campos, foco gerenciado em modais (`<dialog>`), navegação por teclado, contraste mantido.
- Nenhum `<script>` legado do módulo no `index.html` nem código legado que ele usava.
- Bundle, medido como no ADR-013 §2.12: os *chunks* do módulo (gzip) contra os scripts legados do módulo, sem o vendor. O limite é de +15%; acima disso, o PR mostra a causa e o mantenedor decide. O limite rígido é de 150 KiB gzip na carga inicial de qualquer rota. Reporte os tamanhos antes e depois.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na documentação. Se alguma mudou requisito ou contrato, a especificação (`docs/spec/` ou `SPEC.md`) já deve estar atualizada no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Se algo neste prompt contradisser o `AGENTS.md`, o `SPEC.md` ou um ADR, **pare e pergunte** antes de implementar.
