# F10 — Tela de importação de planilha

**Pré-requisitos:** B13 e F09
**Leitura obrigatória do agente:** `docs/spec/catalogo-projetos.md` RF-107–109, RN-110–117, §7

---

## Prompt

Assistente em 4 passos em `apps/web/src/modules/catalog/import/`:
1. **Fornecedor e arquivo:** escolher o fornecedor; enviar `.xlsx`/`.csv` (validar extensão e tamanho no front antes de enviar); link para baixar o modelo.
2. **Associar colunas:** mostrar as colunas detectadas, pré-preenchidas pela associação salva; destacar as obrigatórias.
3. **Pré-visualização**, em grupos com contadores: novos, preços alterados (antigo → novo, com variação em %), sem mudança (recolhido), erros (linha e motivo, com opção de baixar a lista), sem correspondência (escolher "vincular a…" entre as sugestões ou buscar um produto, "criar novo" ou "ignorar"), ofertas ausentes ("manter" ou "desativar"). Mostrar o tempo restante até a pré-visualização expirar.
4. **Confirmar e aplicar:** resumo final; em 409 (expirou ou mudou), explicar e oferecer refazer a pré-visualização.
- Listas grandes (5.000 linhas) com rolagem virtualizada.
- Acessibilidade: cada passo com título e foco gerenciado.
- Playwright com uma planilha sintética cobrindo os grupos.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na especificação. Se alguma mudou requisito ou contrato, `docs/spec/catalogo-projetos.md` já deve estar atualizado no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Área sensível (`DEVELOPER.md` §7.3)? Se sim, a revisão independente da branch inteira é feita **antes** do PR.
Se algo neste prompt contradisser o `AGENTS.md`, o SPEC ou um ADR, **pare e pergunte** antes de implementar.
